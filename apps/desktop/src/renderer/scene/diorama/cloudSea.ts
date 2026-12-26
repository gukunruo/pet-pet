import * as THREE from 'three'
import type { Slice } from './atmosphere'

const CLOUD_SCALE = 0.5
const CLOUD_TOP = -8.3

/** 烘一张可循环的体积噪声，逐帧渲染只采样纹理。 */
function makeDensityTexture(): THREE.Data3DTexture {
  const size = 64
  const samples = new Float32Array(size ** 3)
  const data = new Uint8Array(samples.length * 4)
  let seed = 721953
  for (const [cells, weight] of [[4, 0.59], [9, 0.28], [19, 0.13]]) {
    const lattice = new Float32Array(cells ** 3)
    for (let i = 0; i < lattice.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      lattice[i] = seed / 4294967296
    }
    const indices = Array.from({ length: size }, (_, i) => Math.floor(i * cells / size))
    const blend = indices.map((index, i) => {
      const f = i * cells / size - index
      return f * f * (3 - 2 * f)
    })
    const idx = (x: number, y: number, z: number) => x + cells * (y + cells * z)
    const lerp = THREE.MathUtils.lerp
    for (let z = 0; z < size; z++) {
      const z0 = indices[z]
      const z1 = (z0 + 1) % cells
      for (let y = 0; y < size; y++) {
        const y0 = indices[y]
        const y1 = (y0 + 1) % cells
        for (let x = 0; x < size; x++) {
          const x0 = indices[x]
          const x1 = (x0 + 1) % cells
          const a = lerp(lattice[idx(x0, y0, z0)], lattice[idx(x1, y0, z0)], blend[x])
          const b = lerp(lattice[idx(x0, y1, z0)], lattice[idx(x1, y1, z0)], blend[x])
          const c = lerp(lattice[idx(x0, y0, z1)], lattice[idx(x1, y0, z1)], blend[x])
          const d = lerp(lattice[idx(x0, y1, z1)], lattice[idx(x1, y1, z1)], blend[x])
          samples[x + size * (y + size * z)] += weight * lerp(lerp(a, b, blend[y]), lerp(c, d, blend[y]), blend[z])
        }
      }
    }
  }
  const index = (x: number, y: number, z: number) => x + size * (y + size * z)
  const smooth = THREE.MathUtils.smoothstep
  const density = new Float32Array(samples.length)
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const cover = samples[index(x, 28, z)]
      const cloudTop = 0.10 + 0.49 * (1 - smooth(cover, 0.31, 0.71))
      for (let y = 0; y < size; y++) {
        const i = index(x, y, z)
        const depth = (y + 0.5) / size
        const body = samples[i]
        const crown = smooth(depth - cloudTop + (body - 0.5) * 0.53, -0.035, 0.092)
        const base = 1 - smooth(depth, 0.67, 0.99)
        const billow = smooth(body * 0.68 + cover * 0.32, 0.405, 0.62)
        density[i] = crown * base * billow
      }
    }
  }

  // 同时烘入局部斜率和上方透光量，光照与密度用同一次采样取得。
  const pack = (value: number) => Math.round(THREE.MathUtils.clamp(value, 0, 1) * 255)
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      let overhead = 0
      for (let y = 0; y < size; y++) {
        const i = index(x, y, z)
        const dx = density[index((x + 1) % size, y, z)] - density[index((x + size - 1) % size, y, z)]
        const dz = density[index(x, y, (z + 1) % size)] - density[index(x, y, (z + size - 1) % size)]
        data[i * 4] = pack(density[i])
        data[i * 4 + 1] = pack(0.5 + dx * 0.96)
        data[i * 4 + 2] = pack(Math.exp(-overhead * 4.0 / size))
        data[i * 4 + 3] = pack(0.5 + dz * 0.96)
        overhead += density[i]
      }
    }
  }
  const texture = new THREE.Data3DTexture(data, size, size, size)
  texture.format = THREE.RGBAFormat
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.wrapS = texture.wrapR = THREE.RepeatWrapping
  texture.needsUpdate = true
  return texture
}

export function createCloudSea(scene: THREE.Scene) {
  const density = makeDensityTexture()
  const uniforms = {
    uDensity: { value: density },
    uFlow: { value: new THREE.Vector3() },
    uShadow: { value: new THREE.Color() },
    uLit: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3() },
    uSun: { value: 0 },
    uOvercast: { value: 0 },
    uFog: { value: 0 },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vEntry;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vEntry = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform highp sampler3D uDensity;
      uniform vec3 uFlow;
      uniform vec3 uShadow;
      uniform vec3 uLit;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform float uSun;
      uniform float uOvercast;
      uniform float uFog;
      varying vec3 vEntry;
      const int steps = 13;
      const float depth = 16.0;

      void main() {
        vec3 ray = normalize(vEntry - cameraPosition);
        float start = length(vEntry - cameraPosition);
        float span = min(depth / max(0.001, -ray.y), 224.0 - start);
        if (span <= 0.0) discard;
        float stepSize = span / float(steps);
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        vec3 p = vEntry + ray * (0.25 + 0.5 * jitter) * stepSize;
        vec3 stride = ray * stepSize;
        float opticalScale = min(stepSize, 11.0) * (0.52 + uOvercast * 0.18);
        vec3 color = vec3(0.0);
        float alpha = 0.0;

        // 同一个世界空间的云海，从不同机位能看到不同厚度和遮叠。
        for (int i = 0; i < steps; i++) {
          vec3 uvw = vec3(p.x * 0.011, (vEntry.y - p.y) / depth, p.z * 0.011) + uFlow;
          vec4 sampleData = texture(uDensity, uvw);
          float cloud = sampleData.r;
          if (cloud > 0.015) {
            float facingLight = dot((sampleData.ga - 0.5) * -2.0, uSunDir.xz);
            float light = clamp(0.16 + sampleData.b * 0.81 + facingLight * uSun * 0.57, 0.06, 1.0);
            float opacity = 1.0 - exp(-cloud * opticalScale);
            float weight = (1.0 - alpha) * opacity;
            color += mix(uShadow, uLit, light) * weight;
            alpha += weight;
            if (alpha > 0.98) break;
          }
          p += stride;
        }
        if (alpha < 0.002) discard;
        float aerial = smoothstep(40.0, 198.0, start);
        vec3 litColor = mix(color, uHorizon * alpha, aerial * (0.44 + uFog * 0.37));
        float fade = (1.0 - smoothstep(133.0, 214.0, start)) * (1.0 - uFog * 0.26);
        gl_FragColor = vec4(litColor, alpha) * fade;
      }
    `,
  })
  const geometry = new THREE.PlaneGeometry(460, 460).rotateX(-Math.PI / 2)
  const volumeScene = new THREE.Scene()
  volumeScene.name = 'CloudSeaVolume'
  const volume = new THREE.Mesh(geometry, material)
  volume.name = 'CloudSeaDensity'
  volume.position.y = CLOUD_TOP
  volumeScene.add(volume)

  // 云团的边缘本来就柔和，体积采样在半分辨率的线性缓冲区里完成。
  // 合成仍沿用原云面的位置、深度测试和透明物排序，庭院与鲲鹏保持全分辨率。
  const cloudTarget = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
  })
  const composite = new THREE.ShaderMaterial({
    uniforms: { uCloud: { value: cloudTarget.texture } },
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec4 vClip;
      void main() {
        vClip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = vClip;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uCloud;
      varying vec4 vClip;
      void main() {
        vec2 uv = vClip.xy / vClip.w * 0.5 + 0.5;
        gl_FragColor = texture2D(uCloud, uv);
      }
    `,
  })
  const surface = new THREE.Mesh(geometry, composite)
  surface.name = 'CloudSea'
  surface.position.y = CLOUD_TOP
  surface.renderOrder = 3
  scene.add(surface)
  const white = new THREE.Color()
  const bufferSize = new THREE.Vector2()

  return {
    render(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
      if (!surface.visible) return
      renderer.getDrawingBufferSize(bufferSize)
      const width = Math.max(1, Math.ceil(bufferSize.x * CLOUD_SCALE))
      const height = Math.max(1, Math.ceil(bufferSize.y * CLOUD_SCALE))
      if (cloudTarget.width !== width || cloudTarget.height !== height) cloudTarget.setSize(width, height)
      const previousTarget = renderer.getRenderTarget()
      const previousAlpha = renderer.getClearAlpha()
      renderer.setRenderTarget(cloudTarget)
      // 透明黑让双线性插值不会在云团边缘混入底色。
      renderer.setClearAlpha(0)
      renderer.render(volumeScene, camera)
      renderer.setClearAlpha(previousAlpha)
      renderer.setRenderTarget(previousTarget)
    },
    update(slice: Slice): void {
      const flow = uniforms.uFlow.value
      flow.x = (flow.x + slice.dt * (0.0105 + slice.wind * 0.0035 * slice.windX)) % 1
      flow.z = (flow.z + slice.dt * slice.wind * 0.0018) % 1
      const { r, g, b } = slice.skyTop
      const daylight = THREE.MathUtils.smoothstep(r * 0.2126 + g * 0.7152 + b * 0.0722, 0.02, 0.42)
      uniforms.uLit.value.copy(slice.skyBottom).lerp(slice.cloudTint, 0.16 + 0.76 * daylight).lerp(slice.sunColor, slice.sunLevel * 0.08)
      uniforms.uShadow.value.copy(slice.skyTop).lerp(slice.skyBottom, 0.58).multiplyScalar(0.61 + 0.12 * daylight)
      uniforms.uHorizon.value.copy(slice.skyBottom).lerp(white, daylight * 0.12)
      uniforms.uSunDir.value.copy(slice.sunDir)
      uniforms.uSun.value = slice.sunLevel
      uniforms.uOvercast.value = slice.cloud
      uniforms.uFog.value = slice.fog
    },
    dispose(): void {
      scene.remove(surface)
      geometry.dispose()
      material.dispose()
      composite.dispose()
      cloudTarget.dispose()
      density.dispose()
    },
  }
}
