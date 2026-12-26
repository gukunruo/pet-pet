import type { CareModel, Plant } from './potting'

type Tool = CareModel | Plant | 'seeds' | 'sprout' | 'pick' | 'tree' | 'snail' | 'snack' | 'back' | 'chat' | 'settings' | 'dew' | 'expand'

/** 同一套 24 格线描；材质和颜色由桌上的三维物件表现。 */
const outlines: Record<Tool, string> = {
  CanPlastic: 'M6 9V7a2 2 0 0 1 2-2h4m-7 7H4a2.5 2.5 0 1 0 0 5h1m10-3 5-5 2 2-6 7m-3-9H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-6a3 3 0 0 0-3-3Z',
  CanIron: 'M9 9V5h4m-8 7H4a2.5 2.5 0 1 0 0 5h1m10-3 5-5 2 2-6 7M6 13h9M6 16h9m-3-7H8a3 3 0 0 0-3 3v6a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-5a4 4 0 0 0-4-4Z',
  CanSilver: 'M9 9V5h4m-8 7H4a2.5 2.5 0 1 0 0 5h1m10-3 5-5 2 2-6 7m-5-6c-1.3 1.4-2 2.4-2 3.3a2 2 0 1 0 4 0c0-.9-.7-1.9-2-3.3Zm1-3H8a3 3 0 0 0-3 3v6a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-5a4 4 0 0 0-4-4Z',
  CanGold: 'M6 10V8a3 3 0 0 1 3-3h3m-7 8H4a2.5 2.5 0 1 0 0 5h1m10-3 4-5 2 2-5 6m4-12V4m2 4h1m-14 7 2-2 2 2-2 2Zm3-5H8a3 3 0 0 0-3 3v5a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-4a4 4 0 0 0-4-4Z',
  FeedBasic: 'M8 3h8l-1 4 3 3 2 8a2 2 0 0 1-2 3H6a2 2 0 0 1-2-3l2-8 3-3Zm1 4h6m-6 9c0-3 3-4 6-4 0 3-2 5-5 5m-1 1 3-3',
  FeedMineral: 'M7 4h10v4H7zm0 4-1 3v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-8l-1-3m-11 4h12m-12 6h12m-9-3h.01m3 1h.01m3-1h.01',
  FeedTonic: 'M9 3h6v4H9zm1 4v3l-3 3v6a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-6l-3-3V7m-2 6q-4 5 0 5t0-5Z',
  seeds: 'M5 3h14v18H5zm0 1 4 3h6l4-3m-7 14v-4m0 1q-4 0-4-4 4 0 4 4Zm0 1q0-4 4-4 0 4-4 4Z',
  sprout: 'M12 20v-7m0 2C6 15 4 11 4 7c5 0 8 2 8 8Zm0 1c0-6 3-9 8-9 0 5-3 9-8 9ZM8 20h8',
  pick: 'M3 11h18m-16 0 2 8a2 2 0 0 0 2 1h6a2 2 0 0 0 2-1l2-8M7 11l5-7 5 7m-8 3 1 3m4 0 1-3',
  tree: 'M12 14v7m-4 0h8m-9-6a4 4 0 0 1-1-8 6 6 0 0 1 12 0 4 4 0 0 1-1 8Z',
  snail: 'M2 18h13c4 0 6-2 6-5a2.5 2.5 0 0 0-5 0v2h-2m-12 3 2-3a6 6 0 1 1 9 0m-9 0h4a3 3 0 1 0-2.6-4.5m12.6 1V7m2 4 2-3',
  snack: 'M12 7c2-3 7-1 7 3 0 3-2 8-5 8-1 0-1-.5-2-.5s-1 .5-2 .5c-3 0-5-5-5-8 0-4 5-6 7-3Zm0 0c0-2 1-4 4-4',
  back: 'm14 6-6 6 6 6',
  chat: 'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm2 6h10',
  settings: 'M4 7h6m4 0h6M4 17h10m4 0h2M10 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm4 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z',
  dew: 'M12 3c3 4 6 7.3 6 11a6 6 0 0 1-12 0c0-3.7 3-7 6-11Z',
  expand: 'M3 12h12m-11 0 2 7h6l2-7m3-5h5m-2.5-2.5v5',
  calendula: 'M12 9V6m0 7v3m-2-5H7m7 0h3m-6.5-1.5-2-2m5 5 2 2m0-7-2 2m-3 3-2 2M12 16v5m0-2 3-1M12 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  viola: 'M12 9c-4-6-9-1-6 2-4 3 1 7 4 4 1 5 6 4 6 0 5 1 6-4 2-5 1-4-4-6-6-1Zm0 3h.01m0 5v4',
  mint: 'M5 19c4 0 12-3 13-13C8 4 3 9 5 19Zm0 0-2 2m4-4 7-7m-4 4v-3m0 3h4',
  strawberry: 'M12 8c-3-2-7-1-7 3 0 4 4 9 7 10 3-1 7-6 7-10 0-4-4-5-7-3Zm0 0V3m0 5L8 5m4 3 4-3m-7 8h.01m6 0h.01m-3 4h.01',
  lavender: 'M12 21V6m0 13c-4 0-6-2-7-4 3 0 6 1 7 4Zm0-2c3 0 5-2 6-4-3 0-5 2-6 4Zm0-11-2-2 2-2 2 2Zm0 2-3-2m3 6-3-2m3 0 3-2m-3 6 3-2',
  rosemary: 'M8 21c3-8 5-13 9-18m-3 6-4-3m5 1 4-1m-7 7-4-3m5 1 5-1m-8 7-4-3m5 1 5-1',
}

export function PottingTool({ kind }: { kind: Tool }) {
  return <svg className="potting-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
    fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <path d={outlines[kind]} />
  </svg>
}
