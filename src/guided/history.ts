import { useEffect, useEffectEvent } from 'react'

// Store positions only. The draft lives in the wizard, never in the URL or in
// individual history entries. Depth zero is the screen that opened the wizard.
function depth() {
  const n = history.state?.qa2Step
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : 0
}

export function syncSteps(target: number) {
  const current = depth()
  if (current > target) history.go(target - current)
  for (let i = current + 1; i <= target; i++) history.pushState({ qa2Step: i }, '')
}

export function useStepHistory(
  index: number,
  navigate: (index: number) => void,
  cancel: () => void,
  dismiss?: () => void,
) {
  const onBack = useEffectEvent(() => {
    const position = depth()
    if (position === index + 1) return
    if (dismiss) {
      syncSteps(index + 1)
      dismiss()
    } else if (position === 0) {
      cancel()
    } else {
      navigate(position - 1)
    }
  })
  const escape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || dismiss || document.querySelector('dialog[open]'))
      return
    event.preventDefault()
    cancel()
  })
  useEffect(() => {
    syncSteps(index + 1)
  }, [index, !!dismiss])
  useEffect(() => {
    window.addEventListener('popstate', onBack)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('popstate', onBack)
      window.removeEventListener('keydown', escape)
    }
  }, [])
}
