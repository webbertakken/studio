// The 3D viewer (information-architecture.md, Make: 3D): one GLB on the lit stage, in a fixed 4:3 frame. Drag to
// orbit, the wheel or a pinch to zoom, Reset view and a lighting choice; the focused viewer takes the arrow keys,
// `+`, `-` and `0`. It renders only when something changes and never turns on its own. Loaded lazily: three.js
// ships only with the 3D mode.
import { RotateCcw } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Chip, StateWord } from '../../../../design/controls'
import { DRAW_AGAIN } from '../../../../shared/drawAgain'
import { messageOf, unreachable } from '../../../../shared/kernel'
import { telemetry } from '../../../../shared/telemetry'
import {
  FIELD_OF_VIEW_DEG,
  framedView,
  keyAction,
  LIGHTINGS,
  pictureView,
  viewAfter,
  ZOOM_LIMITS,
  type Lighting,
  type View,
} from './meshView'

export type MeshViewerProps = {
  /** Where the run's GLB is served from. */
  readonly modelPath: string
  /** Reads the GLB's bytes through the member's session; a test hands its own. */
  readonly loadModel: (path: string) => Promise<ArrayBuffer>
  /** What the model is, for the viewer's accessible name. */
  readonly label: string
  /** The model is shown: `draw` draws the picture its tile can show, or null once the viewer is gone. */
  readonly onShown?: ((draw: () => Promise<Blob | null>) => void) | undefined
}

type Scene = {
  readonly renderer: THREE.WebGLRenderer
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly controls: OrbitControls
  readonly lights: THREE.Group
  readonly room: THREE.Texture
  readonly render: () => void
}

const HELP =
  'Drag to turn it; the wheel or a pinch zooms. With the viewer focused, the arrow keys turn it, + and - zoom and 0 resets the view.'

const vector = (v: { x: number; y: number; z: number }) => new THREE.Vector3(v.x, v.y, v.z)

const isMesh = (object: THREE.Object3D): object is THREE.Mesh =>
  'isMesh' in object && object.isMesh === true

const lightOf = (light: Lighting['lights'][number]): THREE.Light => {
  switch (light.kind) {
    case 'ambient':
      return new THREE.AmbientLight(0xffffff, light.intensity)
    case 'hemisphere':
      return new THREE.HemisphereLight(light.sky, light.ground, light.intensity)
    case 'directional': {
      const directional = new THREE.DirectionalLight(0xffffff, light.intensity)
      directional.position.copy(vector(light.from))
      return directional
    }
    default:
      return unreachable(light)
  }
}

/** Free what a model holds on the GPU: its geometries, materials and their textures. */
const dispose = (object: THREE.Object3D) => {
  object.traverse((child) => {
    if (!isMesh(child)) return
    child.geometry.dispose()
    for (const material of [child.material].flat()) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose()
      }
      material.dispose()
    }
  })
}

/** What draws the scene, transparent, so the lit stage behind the canvas stays the model's ground. */
const startRenderer = (): THREE.WebGLRenderer => {
  try {
    return new THREE.WebGLRenderer({ antialias: true, alpha: true })
  } catch (cause) {
    throw new Error('This browser cannot draw in 3D: WebGL is off or missing.', { cause })
  }
}

const viewOf = (scene: Scene): View => ({
  position: scene.camera.position.clone(),
  target: scene.controls.target.clone(),
})

const show = (scene: Scene, view: View) => {
  scene.camera.position.copy(vector(view.position))
  scene.controls.target.copy(vector(view.target))
  scene.controls.update()
  scene.render()
}

/** A model’s picture is a square of this many pixels: twice what a tile shows. */
const PICTURE_SIDE = 640

/**
 * The model as a tile shows it: square, on nothing, from the side it is first seen from. Drawn on the viewer’s own
 * canvas and put back within one frame, so whoever is turning the model sees none of it.
 */
const pictureOf = (scene: Scene, framed: View): Promise<Blob | null> => {
  const { renderer, camera } = scene
  const seen = viewOf(scene)
  const { aspect } = camera
  const ratio = renderer.getPixelRatio()
  const size = renderer.getSize(new THREE.Vector2())
  const look = (view: View, sides: number) => {
    camera.aspect = sides
    camera.position.copy(vector(view.position))
    camera.lookAt(vector(view.target))
    camera.updateProjectionMatrix()
    scene.render()
  }
  renderer.setPixelRatio(1)
  renderer.setSize(PICTURE_SIDE, PICTURE_SIDE, false)
  look(pictureView(framed), 1)
  const picture = document.createElement('canvas')
  picture.width = PICTURE_SIDE
  picture.height = PICTURE_SIDE
  picture.getContext('2d')?.drawImage(renderer.domElement, 0, 0)
  renderer.setPixelRatio(ratio)
  renderer.setSize(size.x, size.y, false)
  look(seen, aspect)
  return new Promise((resolve) => {
    picture.toBlob(resolve, 'image/webp', 0.9)
  })
}

export default function MeshViewer({ modelPath, loadModel, label, onShown }: MeshViewerProps) {
  const helpId = useId()
  const frame = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene | null>(null)
  const framed = useRef<View | null>(null)
  // What a key does on the canvas: an arrow turns the model, + and - zoom, 0 resets.
  const onKey = useRef((event: globalThis.KeyboardEvent) => {
    const action = keyAction(event.key)
    const current = scene.current
    if (!action || !current || !framed.current) return
    event.preventDefault()
    show(current, viewAfter(action, viewOf(current), framed.current))
  })
  // How the last load ended, and of which model: another model is loading until its own load ends.
  const [loaded, setLoaded] = useState<{
    readonly modelPath: string
    readonly error: string | null
  } | null>(null)
  const state =
    loaded?.modelPath !== modelPath ? 'loading' : loaded.error === null ? 'shown' : 'failed'
  const [lighting, setLighting] = useState<Lighting>(LIGHTINGS[0])

  // The scene: renderer, camera, controls and the room's reflections, for the life of the viewer.
  useEffect(() => {
    const container = frame.current
    if (!container) return undefined
    const renderer = startRenderer()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    const world = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW_DEG, 4 / 3, 0.01, 100)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enablePan = false
    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    const lights = new THREE.Group()
    world.add(lights)
    const render = () => renderer.render(world, camera)
    const resize = () => {
      const { width, height } = container.getBoundingClientRect()
      if (width === 0 || height === 0) return
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      render()
    }
    // The canvas is the widget: focusable, named, and it takes the keys (`onKey`).
    const canvas = renderer.domElement
    canvas.tabIndex = 0
    canvas.className = 'viewer-canvas'
    canvas.setAttribute('role', 'application')
    canvas.setAttribute('aria-roledescription', '3D model viewer')
    const keys = (event: globalThis.KeyboardEvent) => onKey.current(event)
    canvas.addEventListener('keydown', keys)
    container.append(canvas)
    controls.addEventListener('change', render)
    canvas.addEventListener(DRAW_AGAIN, render)
    const observer = new ResizeObserver(resize)
    observer.observe(container)
    scene.current = { renderer, scene: world, camera, controls, lights, room, render }
    resize()
    return () => {
      canvas.removeEventListener('keydown', keys)
      observer.disconnect()
      controls.dispose()
      room.dispose()
      dispose(world)
      renderer.dispose()
      canvas.remove()
      scene.current = null
    }
  }, [])

  const shown = useRef(onShown)
  useEffect(() => {
    shown.current = onShown
  }, [onShown])

  // The model: fetched through the member's session, parsed, framed whole.
  useEffect(() => {
    let cancelled = false
    const current = scene.current
    if (!current) return undefined
    let model: THREE.Object3D | null = null
    const load = async () => {
      try {
        const gltf = await new GLTFLoader().parseAsync(await loadModel(modelPath), '')
        if (cancelled || !scene.current) return
        model = gltf.scene
        current.scene.add(model)
        const sphere = new THREE.Box3().setFromObject(model).getBoundingSphere(new THREE.Sphere())
        const view = framedView(sphere.center, sphere.radius)
        framed.current = view
        const distance = vector(view.position).distanceTo(vector(view.target))
        current.controls.minDistance = distance * ZOOM_LIMITS.near
        current.controls.maxDistance = distance * ZOOM_LIMITS.far
        show(current, view)
        setLoaded({ modelPath, error: null })
        shown.current?.(async () =>
          cancelled || scene.current !== current ? null : pictureOf(current, view),
        )
      } catch (cause) {
        if (cancelled) return
        telemetry.degraded('playground', '3D model could not be shown', { modelPath, error: cause })
        setLoaded({ modelPath, error: messageOf(cause) })
      }
    }
    void load()
    return () => {
      cancelled = true
      framed.current = null
      if (model) {
        current.scene.remove(model)
        dispose(model)
      }
    }
  }, [modelPath, loadModel])

  // The lighting: its lights, and the room's reflections or none.
  useEffect(() => {
    const current = scene.current
    if (!current) return
    current.lights.clear()
    for (const light of lighting.lights) current.lights.add(lightOf(light))
    current.scene.environment = lighting.room ? current.room : null
    current.render()
  }, [lighting])

  // The canvas's accessible name says what the model is and how to move it.
  useEffect(() => {
    const canvas = scene.current?.renderer.domElement
    canvas?.setAttribute('aria-label', label)
    canvas?.setAttribute('aria-describedby', helpId)
  }, [label, helpId])

  return (
    <div className="viewer">
      <div
        ref={frame}
        className="stage-art create-frame viewer-frame"
        aria-busy={state === 'loading'}
      >
        {state === 'loading' ? (
          <output className="viewer-note quiet">Loading the model</output>
        ) : state === 'failed' ? (
          <output className="viewer-note">
            <StateWord state="failed">The model could not be shown</StateWord>
            <span className="quiet">{loaded?.error ?? 'No reason was given.'}</span>
          </output>
        ) : null}
      </div>
      <div className="viewer-bar">
        <fieldset className="viewer-lighting">
          <legend className="quiet type-label">Lighting</legend>
          {LIGHTINGS.map((each) => (
            <Chip
              key={each.id}
              aria-pressed={lighting.id === each.id}
              onClick={() => setLighting(each)}
            >
              {each.label}
            </Chip>
          ))}
        </fieldset>
        <Chip
          icon={RotateCcw}
          disabled={state !== 'shown'}
          onClick={() => {
            if (scene.current && framed.current) show(scene.current, framed.current)
          }}
        >
          Reset view
        </Chip>
      </div>
      <p className="quiet type-label viewer-help" id={helpId}>
        {HELP}
      </p>
    </div>
  )
}
