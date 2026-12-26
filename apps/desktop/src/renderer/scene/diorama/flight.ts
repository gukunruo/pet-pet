/** 同一划翼节奏带动翅膀、尾巴和驮着庭院的躯干。角度为弧度。 */
export function sampleKunCruise(time: number, wingOpen: number) {
  const phase = time * 0.86
  const glide = Math.sin(time * 0.39 + 0.4)
  const effort = 0.7 + 0.3 * Math.cos(time * 0.27 - 0.8)
  // 双翼慢抬、快压，滑翔时收小划幅。向一侧压翼略早，带出身体的侧倾。
  const stroke = Math.sin(phase - 0.24 * Math.cos(phase))
  const leftStroke = Math.sin(phase - 0.24 * Math.cos(phase) - 0.22 * glide)
  const sweep = Math.sin(phase - 0.72) * effort
  const reach = 0.1 + 0.24 * wingOpen
  const turn = Math.sin(time * 0.36 - 0.6)

  return {
    wingOpen,
    rightStroke: reach * stroke * effort,
    leftStroke: reach * leftStroke * effort,
    sweep: (0.035 + 0.055 * wingOpen) * sweep,
    tailYaw: 0.26 * Math.sin(phase - 0.78) + turn * 0.055,
    tailPitch: 0.15 * Math.sin(phase - 1.08),
    tailRoll: turn * 0.065,
    pelvicStroke: Math.sin(phase - 0.55) * 0.21,
    surge: 0.65 * glide + 0.15 * Math.sin(phase - 0.42),
    heave: (0.24 + 0.27 * wingOpen) * Math.sin(phase - 1.2),
    sway: 0.34 * turn,
    bank: (0.019 + 0.025 * wingOpen) * turn,
    yaw: 0.075 * Math.sin(time * 0.36 - 0.91),
    pitch: (0.017 + 0.019 * wingOpen) * Math.sin(phase - 0.77),
  }
}

export type KunCruise = ReturnType<typeof sampleKunCruise>
