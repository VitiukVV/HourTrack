import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import '@/lib/i18n/i18n';

import { OnboardingContext, type OnboardingContextValue } from './onboardingContext';
import { OnboardingHost } from './OnboardingHost';

function renderAt(path: string) {
  const skip = vi.fn();
  const value: OnboardingContextValue = {
    isActive: true,
    currentStep: 1,
    hasCard: false,
    next: vi.fn(),
    back: vi.fn(),
    skip,
    complete: vi.fn(),
  };
  render(
    <MemoryRouter initialEntries={[path]}>
      <OnboardingContext.Provider value={value}>
        <OnboardingHost />
      </OnboardingContext.Provider>
    </MemoryRouter>,
  );
  return { skip };
}

describe('OnboardingHost', () => {
  it('shows the tour on the calendar', () => {
    renderAt('/');
    expect(screen.getByTestId('onboarding-tour')).toBeInTheDocument();
  });

  it('stays off the pages its steps do not point at', () => {
    renderAt('/settings');
    expect(screen.queryByTestId('onboarding-tour')).toBeNull();
  });

  it('Escape skips the tour, unless a dialog already used it', () => {
    const { skip } = renderAt('/');
    const usedByDialog = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });
    usedByDialog.preventDefault();
    document.dispatchEvent(usedByDialog);
    expect(skip).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(skip).toHaveBeenCalledTimes(1);
  });
});
