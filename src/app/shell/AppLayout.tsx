import { useRef } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

import { LanguageSwitcher } from '@/features/settings/LanguageSwitcher';
import { CardsHeader } from '@/features/cards/CardsHeader';
import { OnboardingHost } from '@/features/onboarding/OnboardingHost';
import { DueRemindersBanner } from '@/features/reminders/DueRemindersBanner';
import { NotificationBridge } from '@/features/reminders/NotificationBridge';
import { ReminderBell } from '@/features/reminders/ReminderBell';
import { RemindersScheduler } from '@/features/reminders/RemindersScheduler';
import { cn } from '@/lib/utils/utils';

import { useScrollRestoration } from '@/app/routing/useScrollRestoration';
import { SyncTroubleBanner } from './SyncTroubleBanner';
import { useStickyChromeHeight } from './useStickyChromeHeight';

interface NavItem {
  to: string;
  labelKey: 'nav.calendar' | 'nav.reports' | 'nav.payments' | 'nav.shopping' | 'nav.settings';
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', labelKey: 'nav.calendar', end: true },
  { to: '/reports', labelKey: 'nav.reports' },
  { to: '/payments', labelKey: 'nav.payments' },
  { to: '/shopping', labelKey: 'nav.shopping' },
  { to: '/settings', labelKey: 'nav.settings' },
];

/**
 * The ProfileMenu used to live in the right cluster (sign-out + email
 * surface). Per user request it was removed — Settings (which holds the
 * sign-out flow) is reachable via the primary nav, and the right cluster
 * is now LanguageSwitcher-only.
 *
 * S19 (UR-19-11 / Tasks 25-26): bottom nav stays `sm:hidden` (mobile/tablet
 * only — desktop uses the top nav). Active route is signalled by a primary-
 * color top border + slight bg tint; inactive routes carry a transparent
 * border of the same width so switching routes doesn't cause a 2px layout
 * shift.
 */
export function AppLayout() {
  const { t } = useTranslation();
  const location = useLocation();

  // CardsHeader sits below the primary nav and is only relevant on the
  // calendar/day surfaces (where the user picks an "active" card for
  // day-click create). Reports does NOT use active-card semantics — it has
  // its own multi-select chip row inside ReportsFilters (S20 UR-20-2 /
  // Task 14). Settings and login deliberately omit the header too.
  const showCardsHeader = location.pathname === '/' || location.pathname.startsWith('/day/');

  // The primary header and the CardsHeader stick as ONE block at the top —
  // previously each stuck on its own at a hardcoded offset that didn't match
  // the real heights, so the two overlapped once the page scrolled. Their
  // combined height is published as a CSS variable for the bars that stick
  // below them (CalendarHeader, ReportsFilters).
  const chromeRef = useRef<HTMLDivElement>(null);
  useStickyChromeHeight(chromeRef);

  // Calendar -> day -> back used to land at the top of the month. Mounted here
  // rather than per page so every routed surface gets it from one place.
  useScrollRestoration();

  return (
    <div className="flex min-h-dvh flex-col">
      <div ref={chromeRef} data-testid="sticky-chrome" className="sticky top-0 z-20">
        <header className="border-border bg-background border-b">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
            <NavLink to="/" className="text-lg font-semibold tracking-tight" end>
              {t('app.title')}
            </NavLink>
            <nav aria-label="Primary" className="hidden gap-1 sm:flex">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    cn(
                      'rounded-md px-3 py-1.5 text-sm transition-colors',
                      isActive
                        ? 'bg-secondary text-secondary-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )
                  }
                >
                  {t(item.labelKey)}
                </NavLink>
              ))}
            </nav>
            <div className="flex items-center gap-2">
              <ReminderBell />
              <LanguageSwitcher />
            </div>
          </div>
        </header>

        {showCardsHeader && <CardsHeader calendarFiltered={location.pathname === '/'} />}
      </div>

      <div className="mx-auto w-full max-w-6xl px-4">
        <SyncTroubleBanner />
        <DueRemindersBanner />
      </div>

      <main className="flex-1">
        <div className="mx-auto max-w-6xl px-4 py-6">
          <Outlet />
        </div>
      </main>

      <nav
        aria-label="Mobile primary"
        data-testid="bottom-nav"
        className="border-border bg-background sticky bottom-0 z-10 border-t sm:hidden"
      >
        <div className="mx-auto flex max-w-6xl">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  // S19 (UR-19-11 / Task 26) — primary-color top border on
                  // active route + 5% bg tint signals position at a glance.
                  // Inactive routes carry a transparent border of the same
                  // width so the layout doesn't shift on route change.
                  // S18 — `min-h-[44px]` enforces iOS / Material touch
                  // target on the mobile-only bottom nav.
                  // Spec 015: five items at 360 px — tight padding, and a
                  // label that still does not fit is cut, never wrapped.
                  // `flex-auto`: long labels take the room short ones leave.
                  'flex min-h-[44px] min-w-0 flex-auto items-center justify-center border-t-2 px-1 py-3 text-center text-xs transition-colors',
                  isActive
                    ? 'border-primary bg-primary/5 text-foreground font-medium'
                    : 'text-muted-foreground border-transparent',
                )
              }
            >
              <span className="truncate">{t(item.labelKey)}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      {/* S28 — mount-once scheduler that toasts reminders crossing due while
          the app is open. Invisible; renders nothing. */}
      <RemindersScheduler />
      {/* Spec 013 — routes reminder-notification taps (SW message / launch URL). */}
      <NotificationBridge />

      {/* Onboarding tour host — renders the active step into a portal. Mounted
          inside AppLayout so the spotlight selectors (CardsHeader, DayCell)
          are already in the DOM by the time the tooltip positions itself. */}
      <OnboardingHost />
    </div>
  );
}
