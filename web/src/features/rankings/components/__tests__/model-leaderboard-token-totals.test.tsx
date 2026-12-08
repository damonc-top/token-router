/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

import type { ModelRanking } from '../../types'
import { ModelLeaderboard } from '../model-leaderboard'

const ROWS: ModelRanking[] = [
  {
    rank: 1,
    model_name: 'alpha-one',
    vendor: 'Alpha',
    category: 'all',
    total_tokens: 1_200_000_000,
    cached_tokens: 300_000_000,
    uncached_tokens: 900_000_000,
    share: 0.5,
    growth_pct: 12,
  },
  {
    rank: 2,
    model_name: 'beta-two',
    vendor: 'Beta',
    category: 'all',
    total_tokens: 250_000_000,
    cached_tokens: 50_000_000,
    uncached_tokens: 200_000_000,
    share: 0.25,
    growth_pct: -3.5,
  },
  {
    rank: 3,
    model_name: 'gamma-three',
    vendor: 'Gamma',
    category: 'all',
    total_tokens: 45_000_000,
    cached_tokens: 5_000_000,
    uncached_tokens: 40_000_000,
    share: 0.15,
    growth_pct: 0,
  },
  {
    rank: 4,
    model_name: 'delta-four',
    vendor: 'Delta',
    category: 'all',
    total_tokens: 12_345_678,
    cached_tokens: 0,
    uncached_tokens: 12_345_678,
    share: 0.1,
    growth_pct: 7,
  },
]

const EXPECTED_SPLITS = [
  { display: '1.20B', tooltip: 'Cached 300.0M / Uncached 900.0M' },
  { display: '250.0M', tooltip: 'Cached 50.0M / Uncached 200.0M' },
  { display: '45.0M', tooltip: 'Cached 5.00M / Uncached 40.0M' },
  { display: '12.3M', tooltip: 'Cached 0 / Uncached 12.3M' },
]

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined)
})

async function renderLeaderboard(variant: 'default' | 'compact') {
  const root = createRootRoute({
    component: () => (
      <>
        <ModelLeaderboard rows={ROWS} variant={variant} />
        <Outlet />
      </>
    ),
  })
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: '/pricing/$modelId',
        component: () => <div>Model pricing</div>,
      }),
      createRoute({
        getParentRoute: () => root,
        path: '/pricing',
        component: () => <div>Vendor pricing</div>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  await router.load()
  render(<RouterProvider router={router} />)
}

async function hoverEveryRow(user: ReturnType<typeof userEvent.setup>) {
  for (const expected of EXPECTED_SPLITS) {
    await user.hover(screen.getByText(expected.display))
    expect(await screen.findByText(expected.tooltip)).toBeInTheDocument()
  }
}

test('shows the cached / uncached split for every row in the default leaderboard', async () => {
  const user = userEvent.setup()
  await renderLeaderboard('default')

  expect(screen.getAllByText('tokens')).toHaveLength(ROWS.length)
  await hoverEveryRow(user)
})

test('shows the cached / uncached split for every row in the compact leaderboard', async () => {
  const user = userEvent.setup()
  await renderLeaderboard('compact')

  expect(screen.queryByText('tokens')).toBeNull()
  await hoverEveryRow(user)
})

test('keeps model and vendor links clickable next to the token totals', async () => {
  const user = userEvent.setup()
  await renderLeaderboard('default')

  await user.click(screen.getByRole('link', { name: 'alpha-one' }))
  expect(await screen.findByText('Model pricing')).toBeInTheDocument()

  await user.click(screen.getByRole('link', { name: 'alpha' }))
  expect(await screen.findByText('Vendor pricing')).toBeInTheDocument()
})
