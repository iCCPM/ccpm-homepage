import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { GlobalUnit } from '../api/client'

export const STATUS_COLOR: Record<string, string> = {
  built_not_operating: '#3D8FA8',
  operating: '#2F8F62',
  decommissioned: '#8A9199',
  under_construction: '#2F6FDB',
}

const MARKER_SCALE = 2.15

function latLonToVec(lat: number, lon: number, r: number) {
  const phi = (90 - lat) * (Math.PI / 180)
  const theta = (lon + 180) * (Math.PI / 180)
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta),
  )
}

function markerGeometry(model: string) {
  switch (model) {
    case 'CPR1000':
      return new THREE.ConeGeometry(0.028, 0.058, 3)
    case 'EPR':
      return new THREE.OctahedronGeometry(0.03)
    case 'AP1000':
      return new THREE.BoxGeometry(0.04, 0.04, 0.04)
    case 'VVER-1200':
      return new THREE.CylinderGeometry(0.022, 0.022, 0.05, 6)
    case 'APR1400':
      return new THREE.TorusGeometry(0.014, 0.022, 12, 22)
    case 'OTHER':
      return new THREE.TorusGeometry(0.010, 0.023, 12, 22)
    default:
      return new THREE.SphereGeometry(0.024, 16, 16)
  }
}

function addCrossGrid(group: THREE.Group) {
  const mat = new THREE.LineBasicMaterial({
    color: 0x2f5f8c,
    transparent: true,
    opacity: 0.9,
  })
  const viewDir = { value: new THREE.Vector3(0, 0, 1) }
  const minFacing = { value: 0.34 }
  const fadeEnd = { value: 0.66 }
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uViewDir = viewDir
    shader.uniforms.uMinFacing = minFacing
    shader.uniforms.uFadeEnd = fadeEnd
    shader.vertexShader = `varying vec3 vGlobeLocal;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvGlobeLocal = position;',
    )
    shader.fragmentShader = `varying vec3 vGlobeLocal;\nuniform vec3 uViewDir;\nuniform float uMinFacing;\nuniform float uFadeEnd;\n${shader.fragmentShader}`.replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      float globeFacing = dot(normalize(vGlobeLocal), uViewDir);
      if (globeFacing < uMinFacing) discard;
      diffuseColor.a *= smoothstep(uMinFacing, uFadeEnd, globeFacing);`,
    )
  }
  mat.customProgramCacheKey = () => 'globe-cross-limb-clip'
  const radius = 0.997
  const arm = 0.034
  for (let lat = -84; lat <= 84; lat += 12) {
    for (let lon = -180; lon < 180; lon += 12) {
      const center = latLonToVec(lat, lon, radius)
      const nextLon = latLonToVec(lat, lon + 2, radius)
      const nextLat = latLonToVec(lat + 2, lon, radius)
      const east = nextLon.clone().sub(center).normalize()
      const north = nextLat.clone().sub(center).normalize()
      const h = new THREE.BufferGeometry().setFromPoints([
        center.clone().addScaledVector(east, -arm),
        center.clone().addScaledVector(east, arm),
      ])
      const v = new THREE.BufferGeometry().setFromPoints([
        center.clone().addScaledVector(north, -arm),
        center.clone().addScaledVector(north, arm),
      ])
      group.add(new THREE.Line(h, mat))
      group.add(new THREE.Line(v, mat))
    }
  }
  return { viewDir, minFacing, fadeEnd }
}

interface Props {
  units: GlobalUnit[]
  selectedId: string | null
  onSelect: (id: string | null) => void
  autoRotate: boolean
  reducedMotion: boolean
  statusFilter: Record<string, boolean>
  reactorFilter: Record<string, boolean>
  countryFilter: string
  keyword: string
}

export function EnergyGlobeHost(props: Props) {
  const key = [
    props.units.length,
    Object.entries(props.statusFilter)
      .filter(([, v]) => v)
      .map(([k]) => k)
      .join(','),
    Object.entries(props.reactorFilter)
      .filter(([, v]) => v)
      .map(([k]) => k)
      .join(','),
    props.countryFilter,
    props.keyword,
  ].join('|')
  return <EnergyGlobe key={key} {...props} />
}

function EnergyGlobe({
  units,
  selectedId,
  onSelect,
  autoRotate,
  reducedMotion,
  statusFilter,
  reactorFilter,
  countryFilter,
  keyword,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef({
    autoRotate,
    reducedMotion,
    selectedId,
    onSelect,
  })
  stateRef.current = { autoRotate, reducedMotion, selectedId, onSelect }

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return units.filter((u) => {
      if (statusFilter[u.status] === false) return false
      if (reactorFilter[u.model] === false) return false
      if (countryFilter && u.country !== countryFilter) return false
      if (!kw) return true
      return (
        u.name.toLowerCase().includes(kw) ||
        u.country.toLowerCase().includes(kw) ||
        u.model.toLowerCase().includes(kw) ||
        (u.modelShort || '').toLowerCase().includes(kw)
      )
    })
  }, [units, statusFilter, reactorFilter, countryFilter, keyword])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return
    let raf = 0

    const w = mount.clientWidth || 900
    const h = mount.clientHeight || 496
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(30, w / h, 0.1, 100)
    camera.position.set(0, 0, 4.55)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(w, h)
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    mount.appendChild(renderer.domElement)

    scene.add(new THREE.AmbientLight(0xb7d4ea, 0.9))
    const key = new THREE.DirectionalLight(0xffffff, 0.7)
    key.position.set(3.5, 1.8, 2.4)
    scene.add(key)

    const earthGroup = new THREE.Group()
    scene.add(earthGroup)

    const faceLon = 208
    const facingY = Math.PI / 2 - ((faceLon + 180) * Math.PI) / 180
    let rotY = facingY
    let rotX = 0.16
    let userPausedAuto = false
    let targetDist = 4.35

    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 64),
      new THREE.MeshBasicMaterial({
        color: 0x0d2849,
        transparent: true,
        opacity: 0.04,
        depthWrite: false,
      }),
    )
    earthGroup.add(earth)
    const occluder = new THREE.Mesh(
      new THREE.SphereGeometry(0.992, 48, 48),
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true }),
    )
    earthGroup.add(occluder)
    const crossClip = addCrossGrid(earthGroup)

    const outline = new THREE.Mesh(
      new THREE.RingGeometry(0.9948, 1.0052, 384),
      new THREE.MeshBasicMaterial({
        color: 0x113156,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        depthTest: false,
      }),
    )
    outline.renderOrder = 10
    scene.add(outline)

    const markers = new THREE.Group()
    earthGroup.add(markers)
    const markerIndex: Array<{ id: string; mesh: THREE.Object3D; status: string }> = []

    const capsuleModel = (model: string) => model === 'OTHER' || model === 'APR1400'
    const ordered = [
      ...filtered.filter((u) => capsuleModel(u.model)),
      ...filtered.filter((u) => !capsuleModel(u.model)),
    ]
    for (const u of ordered) {
      const geo = markerGeometry(u.model)
      const color = new THREE.Color(STATUS_COLOR[u.status] || '#888')
      const mat = new THREE.MeshBasicMaterial({
        color,
        depthWrite: !capsuleModel(u.model),
      })
      const mesh = new THREE.Mesh(geo, mat)
      const pos = latLonToVec(u.lat, u.lon, 1.008)
      mesh.position.copy(pos)
      mesh.lookAt(pos.clone().multiplyScalar(2))
      mesh.scale.setScalar(MARKER_SCALE)
      mesh.userData = {
        id: u.id,
        status: u.status,
        pulse: u.status === 'under_construction' || u.status === 'built_not_operating',
      }
      markers.add(mesh)
      markerIndex.push({ id: u.id, mesh, status: u.status })
    }

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let dragging = false
    let moved = false
    let lastX = 0
    let lastY = 0

    const onPointerDown = (e: PointerEvent) => {
      dragging = true
      moved = false
      lastX = e.clientX
      lastY = e.clientY
    }
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return
      const dx = e.clientX - lastX
      const dy = e.clientY - lastY
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true
      lastX = e.clientX
      lastY = e.clientY
      rotY += dx * 0.005
      rotX += dy * 0.004
      rotX = Math.max(-0.95, Math.min(0.95, rotX))
      userPausedAuto = true
    }
    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return
      dragging = false
      if (!moved) {
        const rect = renderer.domElement.getBoundingClientRect()
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
        raycaster.setFromCamera(pointer, camera)
        const hits = raycaster.intersectObjects(
          markerIndex.map((m) => m.mesh),
          false,
        )
        if (hits[0]) stateRef.current.onSelect(String(hits[0].object.userData.id))
      }
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      targetDist = Math.max(2.6, Math.min(6.2, targetDist + e.deltaY * 0.0018))
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false })

    const animate = () => {
      raf = requestAnimationFrame(animate)
      const st = stateRef.current
      const rotating = st.autoRotate && !st.reducedMotion && !dragging && !userPausedAuto
      if (rotating) rotY += 0.0016
      earthGroup.rotation.y = rotY
      earthGroup.rotation.x = rotX
      crossClip.viewDir.value.copy(camera.position).normalize()
      crossClip.viewDir.value.applyQuaternion(earthGroup.quaternion.clone().invert())
      outline.quaternion.copy(camera.quaternion)
      camera.position.z += (targetDist - camera.position.z) * 0.12

      const t = performance.now() / 1000
      const world = new THREE.Vector3()
      for (const m of markerIndex) {
        m.mesh.getWorldPosition(world)
        m.mesh.visible = world.z > 0.04
        const selected = m.id === st.selectedId
        const pulse = m.mesh.userData.pulse && !st.reducedMotion ? 1 + Math.sin(t * 2.6) * 0.12 : 1
        m.mesh.scale.setScalar(MARKER_SCALE * (selected ? 1.25 : 1) * pulse)
      }
      renderer.render(scene, camera)
    }
    animate()

    const onReset = () => {
      rotY = facingY
      rotX = 0.16
      targetDist = 4.35
      userPausedAuto = false
    }
    const onResume = () => {
      userPausedAuto = false
    }
    const onZoom = (e: Event) => {
      const dir = Number((e as CustomEvent).detail || 0)
      targetDist = Math.max(2.6, Math.min(6.2, targetDist + (dir > 0 ? -0.45 : 0.45)))
    }
    mount.addEventListener('globe-reset', onReset)
    mount.addEventListener('globe-resume', onResume)
    mount.addEventListener('globe-zoom', onZoom)
    mount.dataset.wireframe = '1'

    const ro = new ResizeObserver(() => {
      const nw = mount.clientWidth
      const nh = Math.max(mount.clientHeight, 1)
      camera.aspect = nw / nh
      camera.updateProjectionMatrix()
      renderer.setSize(nw, nh)
    })
    ro.observe(mount)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      mount.removeEventListener('globe-reset', onReset)
      mount.removeEventListener('globe-resume', onResume)
      mount.removeEventListener('globe-zoom', onZoom)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('wheel', onWheel)
      renderer.dispose()
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement)
    }
  }, [filtered])

  useEffect(() => {
    const el = mountRef.current
    if (!el) return
    if (autoRotate) el.dispatchEvent(new Event('globe-resume'))
  }, [autoRotate])

  return (
    <div
      className="globe-canvas"
      ref={mountRef}
      data-count={filtered.length}
      aria-label="全球核电机组线框地球"
    />
  )
}

function canvasOf(el: HTMLElement | null) {
  return el?.classList.contains('globe-canvas') ? el : el?.querySelector('.globe-canvas')
}

export function resetGlobeView(el: HTMLElement | null) {
  canvasOf(el)?.dispatchEvent(new Event('globe-reset'))
}

export function zoomGlobe(el: HTMLElement | null, dir: 1 | -1) {
  canvasOf(el)?.dispatchEvent(new CustomEvent('globe-zoom', { detail: dir }))
}

export function GlobeFlatView({
  units,
  selectedId,
  onSelect,
  statusFilter,
  reactorFilter,
}: {
  units: GlobalUnit[]
  selectedId: string | null
  onSelect: (id: string) => void
  statusFilter: Record<string, boolean>
  reactorFilter: Record<string, boolean>
}) {
  const shown = units.filter(
    (u) => statusFilter[u.status] !== false && reactorFilter[u.model] !== false,
  )
  return (
    <div className="globe-flat" role="img" aria-label="全球机组二维降级视图">
      <svg viewBox="0 0 720 360" width="100%" height="100%">
        <rect width="720" height="360" fill="#0d2849" />
        {Array.from({ length: 15 }, (_, i) => -84 + i * 12).flatMap((lat) =>
          Array.from({ length: 30 }, (_, i) => -180 + i * 12).map((lon) => {
            const x = ((lon + 180) / 360) * 720
            const y = ((90 - lat) / 180) * 360
            return (
              <g key={`${lat}-${lon}`} stroke="#2f5f8c" strokeWidth="1" opacity="0.9">
                <line x1={x - 5} y1={y} x2={x + 5} y2={y} />
                <line x1={x} y1={y - 5} x2={x} y2={y + 5} />
              </g>
            )
          }),
        )}
        {[
          ...shown.filter((u) => u.model === 'OTHER' || u.model === 'APR1400'),
          ...shown.filter((u) => u.model !== 'OTHER' && u.model !== 'APR1400'),
        ].map((u) => {
          const x = ((u.lon + 180) / 360) * 720
          const y = ((90 - u.lat) / 180) * 360
          const selected = u.id === selectedId
          const capsule = u.model === 'OTHER' || u.model === 'APR1400'
          if (capsule) {
            const thick = selected ? 18 : 14
            const len = selected ? 32 : 26
            return (
              <rect
                key={u.id}
                x={x - len / 2}
                y={y - thick / 2}
                width={len}
                height={thick}
                rx={thick / 2}
                fill={STATUS_COLOR[u.status] || '#888'}
                stroke={selected ? '#fff' : 'none'}
                strokeWidth={1.5}
                style={{ cursor: 'pointer' }}
                onClick={() => onSelect(u.id)}
              />
            )
          }
          return (
            <circle
              key={u.id}
              cx={x}
              cy={y}
              r={selected ? 11.5 : 8.5}
              fill={STATUS_COLOR[u.status] || '#888'}
              stroke={selected ? '#fff' : 'none'}
              strokeWidth={1.5}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelect(u.id)}
            />
          )
        })}
      </svg>
    </div>
  )
}
