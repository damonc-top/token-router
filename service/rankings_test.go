package service

import (
	"os"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/glebarez/sqlite"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/mysql"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func TestRankingSplitTokens(t *testing.T) {
	for _, tc := range []struct {
		name                     string
		total, cached            int64
		wantCached, wantUncached int64
	}{
		{name: "regular split", total: 100, cached: 40, wantCached: 40, wantUncached: 60},
		{name: "cached exceeds total", total: 100, cached: 150, wantCached: 100, wantUncached: 0},
		{name: "negative cached", total: 100, cached: -5, wantCached: 0, wantUncached: 100},
		{name: "negative total", total: -10, cached: 5, wantCached: 0, wantUncached: 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cached, uncached := splitRankingTokens(tc.total, tc.cached)
			assert.Equal(t, tc.wantCached, cached)
			assert.Equal(t, tc.wantUncached, uncached)
			assert.Equal(t, max(tc.total, 0), cached+uncached)
		})
	}
}

// TestRankingsTokenTotals verifies that rankings report the absolute
// cache-inclusive token total: rows with total_tokens use it, historical rows
// add token_used + cache read + cache write, and cached + uncached always
// equals the total.
func TestRankingsTokenTotals(t *testing.T) {
	const (
		baseTime  = int64(1_700_000_000)
		seedTime  = baseTime - 3600
		modelBase = "ranking-test-"
	)
	seedRows := []model.QuotaData{
		// Claude semantics: total_tokens already includes cache read + cache write.
		{ModelName: modelBase + "claude-new", CreatedAt: seedTime, TokenUsed: 120, TotalTokens: 200, CacheReadTokens: 30, CacheCreationTokens: 50, Count: 1},
		// Historical row: absolute total is token_used + cache read + cache write.
		{ModelName: modelBase + "claude-historical", CreatedAt: seedTime, TokenUsed: 120, CacheReadTokens: 20, CacheCreationTokens: 30, Count: 1},
		// Historical row whose cache exceeds token_used.
		{ModelName: modelBase + "claude-exclusive-old", CreatedAt: seedTime, TokenUsed: 20, CacheReadTokens: 80, CacheCreationTokens: 10, Count: 1},
		// One model spanning a new and a historical row.
		{ModelName: modelBase + "claude-mixed", CreatedAt: seedTime, TokenUsed: 60, TotalTokens: 100, CacheReadTokens: 40, Count: 1},
		{ModelName: modelBase + "claude-mixed", CreatedAt: seedTime, TokenUsed: 50, CacheReadTokens: 25, Count: 1},
		// OpenAI semantics: the prompt already includes cached tokens.
		{ModelName: modelBase + "openai-new", CreatedAt: seedTime, TokenUsed: 220, TotalTokens: 220, CacheReadTokens: 30, Count: 1},
		{ModelName: modelBase + "openai-historical", CreatedAt: seedTime, TokenUsed: 180, CacheReadTokens: 30, Count: 1},
	}
	wantByModel := map[string]struct {
		total, cached, uncached int64
		rank                    int
	}{
		modelBase + "openai-new":           {total: 220, cached: 30, uncached: 190, rank: 1},
		modelBase + "openai-historical":    {total: 210, cached: 30, uncached: 180, rank: 2},
		modelBase + "claude-new":           {total: 200, cached: 80, uncached: 120, rank: 3},
		modelBase + "claude-mixed":         {total: 175, cached: 65, uncached: 110, rank: 4},
		modelBase + "claude-historical":    {total: 170, cached: 50, uncached: 120, rank: 5},
		modelBase + "claude-exclusive-old": {total: 110, cached: 90, uncached: 20, rank: 6},
	}
	const (
		wantTotal    = int64(1085)
		wantCached   = int64(345)
		wantUncached = int64(740)
	)

	config, err := rankingConfig("week")
	require.NoError(t, err)
	now := time.Unix(baseTime, 0)

	for _, dialect := range []struct{ name, env string }{
		{"sqlite", ""},
		{"mysql", "TEST_MYSQL_DSN"},
		{"postgres", "TEST_POSTGRES_DSN"},
	} {
		t.Run(dialect.name, func(t *testing.T) {
			var driver gorm.Dialector = sqlite.Open(":memory:")
			if dialect.env != "" {
				dsn := os.Getenv(dialect.env)
				if dsn == "" {
					t.Skip(dialect.env + " is not configured")
				}
				if dialect.name == "mysql" {
					driver = mysql.Open(dsn)
				} else {
					driver = postgres.New(postgres.Config{DSN: dsn, PreferSimpleProtocol: true})
				}
			}
			db, err := gorm.Open(driver, &gorm.Config{})
			require.NoError(t, err)
			sqlDB, err := db.DB()
			require.NoError(t, err)
			sqlDB.SetMaxOpenConns(1)

			previousDB := model.DB
			previousMain, previousLog := common.MainDatabaseType(), common.LogDatabaseType()
			model.DB = db
			common.SetDatabaseTypes(common.DatabaseType(dialect.name), common.DatabaseType(dialect.name))
			t.Cleanup(func() {
				assert.NoError(t, db.Where("model_name LIKE ?", modelBase+"%").Delete(&model.QuotaData{}).Error)
				model.DB = previousDB
				common.SetDatabaseTypes(previousMain, previousLog)
				assert.NoError(t, sqlDB.Close())
			})

			require.NoError(t, db.AutoMigrate(&model.QuotaData{}))
			require.NoError(t, db.Create(&seedRows).Error)

			snapshot, err := buildRankingsSnapshot(config, now)
			require.NoError(t, err)
			require.Len(t, snapshot.Models, len(wantByModel))

			rowsByModel := make(map[string]RankedModel, len(snapshot.Models))
			var modelTotal, modelCached, modelUncached int64
			for _, row := range snapshot.Models {
				rowsByModel[row.ModelName] = row
				modelTotal += row.TotalTokens
				modelCached += row.CachedTokens
				modelUncached += row.UncachedTokens
			}
			assert.Equal(t, wantTotal, modelTotal)
			assert.Equal(t, wantCached, modelCached)
			assert.Equal(t, wantUncached, modelUncached)
			for name, want := range wantByModel {
				row, ok := rowsByModel[name]
				require.Truef(t, ok, "missing ranked model %s", name)
				assert.Equal(t, want.rank, row.Rank, name)
				assert.Equal(t, want.total, row.TotalTokens, name)
				assert.Equal(t, want.cached, row.CachedTokens, name)
				assert.Equal(t, want.uncached, row.UncachedTokens, name)
				assert.Equal(t, row.TotalTokens, row.CachedTokens+row.UncachedTokens, name)
			}

			var vendorTotal, vendorCached, vendorUncached int64
			for _, vendor := range snapshot.Vendors {
				assert.Equal(t, vendor.TotalTokens, vendor.CachedTokens+vendor.UncachedTokens, vendor.Vendor)
				vendorTotal += vendor.TotalTokens
				vendorCached += vendor.CachedTokens
				vendorUncached += vendor.UncachedTokens
			}
			assert.Equal(t, modelTotal, vendorTotal)
			assert.Equal(t, modelCached, vendorCached)
			assert.Equal(t, modelUncached, vendorUncached)

			var historyTotal int64
			for _, point := range snapshot.ModelsHistory.Points {
				historyTotal += point.Tokens
			}
			assert.Equal(t, modelTotal, historyTotal)
		})
	}
}
