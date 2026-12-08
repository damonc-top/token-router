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
import { useTranslation } from 'react-i18next'

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { toIntlLocale } from '@/i18n/languages'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

import { formatTokens } from '../lib/format'

type TokenTotalProps = {
  total: number
  /** Cached input tokens; defaults to 0 for older responses. */
  cached?: number
  /** Uncached tokens; defaults to `total - cached`. */
  uncached?: number
  className?: string
}

/**
 * Token total with a dotted underline that reveals the cached / uncached
 * split on hover or keyboard focus. The tooltip always reports values that
 * add up to the displayed total, even when the split fields are missing.
 */
export function TokenTotal(props: TokenTotalProps) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const total = Math.max(props.total, 0)
  const cached = Math.min(Math.max(props.cached ?? 0, 0), total)
  const uncached = Math.max(props.uncached ?? total - cached, 0)

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            aria-label={t(
              'Total {{total}} tokens — cached {{cached}} / uncached {{uncached}}',
              {
                total: formatNumber(total, locale),
                cached: formatNumber(cached, locale),
                uncached: formatNumber(uncached, locale),
              }
            )}
            className={cn(
              'cursor-default rounded-sm underline decoration-dotted decoration-1 underline-offset-2 decoration-muted-foreground/60 hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
              props.className
            )}
          />
        }
      >
        {formatTokens(total)}
      </TooltipTrigger>
      <TooltipContent>
        {t('Cached {{cached}} / Uncached {{uncached}}', {
          cached: formatTokens(cached),
          uncached: formatTokens(uncached),
        })}
      </TooltipContent>
    </Tooltip>
  )
}
