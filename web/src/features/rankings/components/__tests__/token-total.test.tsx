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
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'

import { TokenTotal } from '../token-total'

test('shows the compact total and the exact cached / uncached split on hover', async () => {
  const user = userEvent.setup()
  render(
    <TokenTotal
      total={1_200_000_000}
      cached={300_000_000}
      uncached={900_000_000}
    />
  )

  expect(screen.getByText('1.20B')).toBeInTheDocument()

  await user.hover(screen.getByText('1.20B'))

  expect(
    await screen.findByText('Cached 300.0M / Uncached 900.0M')
  ).toBeInTheDocument()
})

test('describes the total and its split in the accessible name', () => {
  render(
    <TokenTotal
      total={1_200_000_000}
      cached={300_000_000}
      uncached={900_000_000}
    />
  )

  expect(
    screen.getByLabelText(
      'Total 1,200,000,000 tokens — cached 300,000,000 / uncached 900,000,000'
    )
  ).toBeInTheDocument()
})

test('opens the split tooltip when the total receives keyboard focus', async () => {
  const user = userEvent.setup()
  render(<TokenTotal total={2_000_000} cached={500_000} />)

  await user.tab()

  expect(screen.getByText('2.00M')).toHaveFocus()
  expect(
    await screen.findByText('Cached 500K / Uncached 1.50M')
  ).toBeInTheDocument()
})

test('falls back to zero cached and fully uncached without split fields', async () => {
  const user = userEvent.setup()
  render(<TokenTotal total={42_000} />)

  expect(
    screen.getByLabelText('Total 42,000 tokens — cached 0 / uncached 42,000')
  ).toBeInTheDocument()

  await user.hover(screen.getByText('42K'))

  expect(
    await screen.findByText('Cached 0 / Uncached 42K')
  ).toBeInTheDocument()
})

test('marks the total with a dotted underline affordance', () => {
  render(<TokenTotal total={1_234} />)

  expect(screen.getByText('1.2K')).toHaveClass('underline', 'decoration-dotted')
})
