package model

import (
	"fmt"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// rankingTotalExpr is the absolute cache-inclusive token total. New rows
// record it directly. Historical rows stored token_used without the cache
// columns, so the absolute total is their sum, matching the dashboard's
// "total tokens + cache read + cache write".
const rankingTotalExpr = "CASE WHEN total_tokens > 0 THEN total_tokens " +
	"ELSE token_used + cache_read_tokens + cache_creation_tokens END"

type RankingQuotaTotal struct {
	ModelName    string `json:"model_name"`
	TotalTokens  int64  `json:"total_tokens"`
	CachedTokens int64  `json:"cached_tokens"`
}

type RankingQuotaBucket struct {
	ModelName string `json:"model_name"`
	Bucket    int64  `json:"bucket"`
	Tokens    int64  `json:"tokens"`
}

func GetRankingQuotaTotals(startTime int64, endTime int64) ([]RankingQuotaTotal, error) {
	var rows []RankingQuotaTotal
	query := DB.Table("quota_data").
		Select(fmt.Sprintf(
			"model_name, sum(%s) as total_tokens, "+
				"sum(cache_read_tokens + cache_creation_tokens) as cached_tokens",
			rankingTotalExpr)).
		Where("model_name <> ''").
		Group("model_name").
		Having(fmt.Sprintf("sum(%s) > 0", rankingTotalExpr)).
		Order("total_tokens DESC")
	query = applyRankingQuotaTimeRange(query, startTime, endTime)
	err := query.Find(&rows).Error
	return rows, err
}

type ModelUsageTotal struct {
	ModelName string `json:"model_name"`
	Requests  int64  `json:"requests"`
	Tokens    int64  `json:"tokens"`
}

// GetModelUsageTotals sums requests and tokens per model, including models
// that used no tokens.
func GetModelUsageTotals(startTime int64, endTime int64) ([]ModelUsageTotal, error) {
	var rows []ModelUsageTotal
	query := DB.Table("quota_data").
		Select("model_name, sum(count) as requests, sum(token_used) as tokens").
		Where("model_name <> ''").
		Group("model_name")
	query = applyRankingQuotaTimeRange(query, startTime, endTime)
	err := query.Find(&rows).Error
	return rows, err
}

func GetRankingQuotaBuckets(startTime int64, endTime int64, bucketSize int64) ([]RankingQuotaBucket, error) {
	if bucketSize <= 0 {
		bucketSize = 3600
	}
	bucketExpr := rankingBucketExpr(bucketSize)
	var rows []RankingQuotaBucket
	query := DB.Table("quota_data").
		Select(fmt.Sprintf("model_name, %s as bucket, sum(%s) as tokens", bucketExpr, rankingTotalExpr)).
		Where("model_name <> ''").
		Group(fmt.Sprintf("model_name, %s", bucketExpr)).
		Having(fmt.Sprintf("sum(%s) > 0", rankingTotalExpr)).
		Order("bucket ASC")
	query = applyRankingQuotaTimeRange(query, startTime, endTime)
	err := query.Find(&rows).Error
	return rows, err
}

func rankingBucketExpr(bucketSize int64) string {
	if common.UsingMainDatabase(common.DatabaseTypeMySQL) {
		return fmt.Sprintf("FLOOR(created_at / %d) * %d", bucketSize, bucketSize)
	}
	return fmt.Sprintf("(created_at / %d) * %d", bucketSize, bucketSize)
}

func applyRankingQuotaTimeRange(query *gorm.DB, startTime int64, endTime int64) *gorm.DB {
	if startTime > 0 {
		query = query.Where("created_at >= ?", startTime)
	}
	if endTime > 0 {
		query = query.Where("created_at <= ?", endTime)
	}
	return query
}
