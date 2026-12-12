export type ExampleSelection = { collection: string; slug: string; variant: string }
export type ExampleCard = Pick<ExampleSelection, 'collection' | 'slug'> & { title: string; description: string }
export type ExampleDetails = ExampleCard & { variants: { key: string; label: string }[] }

type DesktopExamples = {
  list(page: number): Promise<{ items: ExampleCard[]; more: boolean }>
  inspect(collection: string, slug: string): Promise<ExampleDetails>
  load(selection: ExampleSelection): Promise<{ title: string; json: string }>
  take(): Promise<ExampleSelection | null>
  finish(): Promise<void>
  onAvailable(callback: () => void): () => void
}

/** Only the native main frame exposes the example catalog and launch queue. */
export function desktopExamples(): DesktopExamples | undefined {
  return typeof window !== 'undefined'
    ? (window as Window & { choronoExamples?: DesktopExamples }).choronoExamples
    : undefined
}
