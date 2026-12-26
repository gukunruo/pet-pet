// 角色动作类型，以及开发帧表绘制 2D 苔苔所需的类型。
import type { Period, Season, WeatherKind } from '../../shared/types'

export type CharacterMood =
  /** Breathing. The only mood that loops for ever. */
  | 'idle'
  /** Raises an arm and waves. */
  | 'wave'
  /** A happy hop. */
  | 'jump'
  /** Looks left, then right. */
  | 'wait'
  /** Droops: the moss wilts. */
  | 'fail'
  /** Squashes down and bounces back, eyes squeezed shut: being patted. */
  | 'pat'
  /** Looks up at the sky. */
  | 'lookUp'
  /** Shakes itself, like a dog coming out of the rain. */
  | 'shake'
  /** Reaches up and stretches. */
  | 'stretch'
  /** A big yawn. */
  | 'yawn'
  /** Held up by the scruff: arms up, eyes wide. Loops while it lasts. */
  | 'pick'
  /** Lands with a squash. */
  | 'drop'
  /** Rubs its eyes with a fist. */
  | 'rubEyes'
  /** Trembles with cold. Loops while it lasts. */
  | 'shiver'

/** What the character wears and how it feels: everything that comes from the environment rather than from an action. */
export interface CharacterLook {
  season: Season
  /** 0..1, how cold a winter is at this latitude. A mild winter gets frost, a cold one gets snow. */
  cold: number
  /** 0..1, how much snow has settled. */
  snow: number
  /** The weather where it stands, or null when nothing is falling. */
  weather: WeatherKind | null
  /** Air temperature in °C, or null when it is not known. */
  temperature: number | null
  period: Period
  /** How many days the two have been together. The sprout on its head grows with it. */
  days: number
}

/** What the face does on top of the mood. */
export interface CharacterFace {
  /** -1 (left) .. 1 (right). */
  lookX: number
  /** -1 (up) .. 1 (down). */
  lookY: number
  /** 0 open .. 1 closed. */
  blink: number
}

export interface CharacterAnimation {
  frames: number
  /** Milliseconds for one pass through the frames. */
  duration: number
  /** Whether the last frame leads back into the first when the mood is played as a loop. */
  loop: boolean
}

export interface CharacterSource {
  /** Canvas size in pixels. The character's feet stand on the bottom edge. */
  width: number
  height: number
  animations: Record<CharacterMood, CharacterAnimation>
  /** Tell the character what the environment is like, so it can dress for it. */
  setLook(look: CharacterLook): void
  /**
   * Draw onto a cleared canvas. `frame` is a position in the mood's keyframes and may be
   * fractional: the character moves between the keys around it. `blend` is 0 when the mood has
   * just changed and 1 once the change has settled; while it is below 1 the character comes from
   * the pose it was last drawn in.
   */
  draw(ctx: CanvasRenderingContext2D, mood: CharacterMood, frame: number, face: CharacterFace, blend?: number): void
  /** A short string that changes whenever the look changes, for deciding when a frame must be redrawn. */
  lookKey(): string
}
