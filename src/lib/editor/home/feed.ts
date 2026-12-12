/** Metadata exposed to the Home renderer. Null sections mean source failure. */
export interface HomeArticle {
  readonly title: string
  readonly url: string
}

export interface HomeRelease {
  readonly version: string
  readonly preview: boolean
  readonly url?: string
  readonly notes?: string
}

export interface HomeFeed {
  readonly releases: readonly HomeRelease[] | null
  readonly news: readonly HomeArticle[] | null
  readonly guides?: readonly HomeArticle[] | null
  readonly blog: readonly HomeArticle[] | null
  readonly stable: { readonly status: 'ready' | 'unavailable'; readonly version: string | null }
}
