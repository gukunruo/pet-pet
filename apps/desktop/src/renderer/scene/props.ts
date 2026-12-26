// 庭院摆设在设置页显示的标签、说明和灯光属性。
import type { PropSetId } from '../../shared/types'

export type PropKind = Exclude<PropSetId, 'auto'>

/** 设置页中的摆设顺序。 */
export const PROP_KINDS: PropKind[] = ['lantern', 'lamp', 'grove']

const NAMES: Record<PropKind, string> = {
  lantern: '石灯笼',
  lamp: '园灯',
  grove: '小树和石头',
}

const DESCRIPTIONS: Record<PropKind, string> = {
  lantern: '院子里的石灯笼，夜里亮起暖光。',
  lamp: '一根木杆园灯，比石灯笼高，夜里照亮更大一片草地。',
  grove: '院子右前方、池塘边的一棵小树和三块石头，随季节换叶色，下雪时顶上积雪。',
}

export const propName = (kind: PropKind): string => NAMES[kind]
export const propDescription = (kind: PropKind): string => DESCRIPTIONS[kind]
/** 摆设是否支持暖灯。 */
export const PROP_LIT: Record<PropKind, boolean> = { lantern: true, lamp: true, grove: false }
