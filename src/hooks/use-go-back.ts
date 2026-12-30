import { useRouter } from '@tanstack/react-router'

/** Goes to the page the person came from. `otherwise` runs when this was the first page they opened. */
export function useGoBack(otherwise: () => void) {
  const { history } = useRouter()
  return () => { if (history.canGoBack()) history.go(-1); else otherwise() }
}
