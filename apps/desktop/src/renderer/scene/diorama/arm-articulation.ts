import * as THREE from 'three'

/** 两段蒙皮按目标掌心解算。肩轴仍由角色原有动作控制。 */
export function createArmArticulation(shoulder: THREE.Object3D | null, suffix: 'L' | 'R', short: boolean) {
  const upper = shoulder?.getObjectByName('TeaUpper' + suffix)
  const lower = shoulder?.getObjectByName('TeaLower' + suffix)
  const grip = shoulder?.getObjectByName('TeaGrip' + suffix)
  if (!shoulder || !upper?.parent || !lower || !grip) return null
  const space = upper.parent
  const upperPosition = upper.position.clone()
  const upperRest = upper.quaternion.clone()
  const lowerRest = lower.quaternion.clone()
  const upperScale = upper.scale.clone()
  const a = lower.position.length()
  const b = grip.position.length()
  const upperDir = lower.position.clone().normalize().applyQuaternion(upperRest)
  const lowerDir = grip.position.clone().normalize().applyQuaternion(lowerRest)
  const localTarget = new THREE.Vector3()
  const direction = new THREE.Vector3()
  const pole = new THREE.Vector3()
  const elbow = new THREE.Vector3()
  const base = new THREE.Vector3()
  const bend = new THREE.Quaternion()
  // 张开或屈肘后不再使用默认姿势的视锥边界。
  shoulder.traverse(node => { if ((node as THREE.SkinnedMesh).isSkinnedMesh) node.frustumCulled = false })

  return {
    reset(flex = 0): void {
      upper.position.copy(upperPosition)
      upper.quaternion.copy(upperRest)
      upper.scale.copy(upperScale)
      lower.quaternion.copy(lowerRest)
      if (flex) lower.quaternion.multiply(bend.setFromEuler(new THREE.Euler(-flex, 0, 0)))
    },
    reach(target: THREE.Vector3, weight: number, out: THREE.Vector3): THREE.Vector3 {
      grip.getWorldPosition(out)
      if (weight <= 0) return out
      // 短臂的苔苔伸肩时先有极小的锁骨移动，剩下的行程靠肘部折叠。
      localTarget.copy(out).lerp(target, weight)
      if (short) {
        space.worldToLocal(base.copy(localTarget)).sub(upperPosition)
        const shift = Math.min(0.34, Math.max(0, base.length() - (a + b) * 0.88)) * weight
        upper.position.addScaledVector(base.normalize(), shift)
      }
      space.worldToLocal(localTarget).sub(upper.position)
      const distance = localTarget.length()
      if (distance < 0.0001) return out
      direction.copy(localTarget).divideScalar(distance)
      const stretch = THREE.MathUtils.clamp(distance / ((a + b) * 0.94), 1, short ? 1.40 : 1.21)
      const reach = THREE.MathUtils.clamp(distance / stretch, Math.abs(a - b) + 0.002, (a + b) * 0.998)
      // 肘朝身体外侧和下方屈，避免向内翻过胸口。
      pole.set(suffix === 'R' ? 0.75 : -0.75, -1, -0.15).applyQuaternion(shoulder.quaternion.clone().invert())
      pole.applyQuaternion(space.quaternion.clone().invert())
      pole.addScaledVector(direction, -pole.dot(direction)).normalize()
      const split = (a * a + reach * reach - b * b) / (2 * reach)
      elbow.copy(direction).multiplyScalar(split).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - split * split)))
      upper.scale.copy(upperScale).multiplyScalar(stretch)
      upper.quaternion.copy(bend.setFromUnitVectors(upperDir, base.copy(elbow).normalize())).multiply(upperRest)
      base.copy(direction).multiplyScalar(reach).sub(elbow).normalize().applyQuaternion(upper.quaternion.clone().invert())
      lower.quaternion.copy(bend.setFromUnitVectors(lowerDir, base)).multiply(lowerRest)
      return grip.getWorldPosition(out)
    },
  }
}
