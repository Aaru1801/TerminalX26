import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/**
 * A rotating 3D model of the fleet: the master computer (sand) in the middle, four
 * glossy machines on a tilted ring, linked by conduit tubes with pulses running along them.
 */
export function Fleet3D({ className = "", intensity = 1 }: { className?: string; intensity?: number }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0.6, 9);

    // lights: one warm key, one rose rim (a single light source feel)
    const key = new THREE.DirectionalLight("#ffe6cf", 2.2 * intensity);
    key.position.set(4, 5, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight("#c97a83", 3 * intensity);
    rim.position.set(-6, -2, -4);
    scene.add(rim);

    const root = new THREE.Group();
    root.rotation.x = 0.35;
    scene.add(root);

    const sand = new THREE.MeshPhysicalMaterial({ color: "#e4bb97", metalness: 0.85, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.15 });
    const chrome = new THREE.MeshPhysicalMaterial({ color: "#2a2a30", metalness: 1, roughness: 0.18, clearcoat: 1 });
    const rose = new THREE.MeshPhysicalMaterial({ color: "#9d5c63", metalness: 0.9, roughness: 0.25, clearcoat: 1 });
    const tubeMat = new THREE.MeshPhysicalMaterial({ color: "#3a3a42", metalness: 1, roughness: 0.3 });
    const pulseMat = new THREE.MeshBasicMaterial({ color: "#f3d3b5" });
    const geos: THREE.BufferGeometry[] = [];
    const track = <T extends THREE.BufferGeometry>(g: T) => (geos.push(g), g);

    // master
    const mc = new THREE.Mesh(track(new THREE.SphereGeometry(0.62, 64, 64)), sand);
    root.add(mc);
    const halo = new THREE.Mesh(track(new THREE.TorusGeometry(0.95, 0.012, 16, 160)), tubeMat);
    halo.rotation.x = Math.PI / 2;
    root.add(halo);

    // subs: strongest first, bigger + closer
    const subs = [
      { r: 0.42, a: 0.3, h: 0.25, m: rose },
      { r: 0.36, a: 1.9, h: -0.35, m: chrome },
      { r: 0.3, a: 3.5, h: 0.4, m: chrome },
      { r: 0.27, a: 5.0, h: -0.2, m: chrome },
    ];
    const R = 2.3;
    const curves: THREE.CatmullRomCurve3[] = [];
    subs.forEach((s) => {
      const p = new THREE.Vector3(Math.cos(s.a) * R, s.h, Math.sin(s.a) * R);
      const node = new THREE.Mesh(track(new THREE.SphereGeometry(s.r, 48, 48)), s.m);
      node.position.copy(p);
      root.add(node);
      // a small "screen" ring on each machine
      const ring = new THREE.Mesh(track(new THREE.TorusGeometry(s.r * 1.35, 0.01, 12, 90)), tubeMat);
      ring.position.copy(p);
      ring.lookAt(0, 0, 0);
      root.add(ring);
      const mid = p.clone().multiplyScalar(0.5).add(new THREE.Vector3(0, 0.55, 0));
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), mid, p]);
      curves.push(curve);
      root.add(new THREE.Mesh(track(new THREE.TubeGeometry(curve, 64, 0.045, 12, false)), tubeMat));
    });

    // outer orbit + dust
    const orbit = new THREE.Mesh(track(new THREE.TorusGeometry(R, 0.006, 8, 240)), tubeMat);
    orbit.rotation.x = Math.PI / 2;
    root.add(orbit);
    const dustGeo = track(new THREE.BufferGeometry());
    const dust = new Float32Array(500 * 3);
    for (let i = 0; i < 500; i++) {
      const u = Math.random() * Math.PI * 2;
      const v = Math.acos(2 * Math.random() - 1);
      const rr = 3.2 + Math.random() * 1.6;
      dust.set([rr * Math.sin(v) * Math.cos(u), rr * Math.cos(v) * 0.6, rr * Math.sin(v) * Math.sin(u)], i * 3);
    }
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dust, 3));
    const dustMat = new THREE.PointsMaterial({ color: "#8a8a92", size: 0.018, transparent: true, opacity: 0.7 });
    root.add(new THREE.Points(dustGeo, dustMat));

    // pulses travelling MC -> machine
    const pulseGeo = track(new THREE.SphereGeometry(0.06, 16, 16));
    const pulses = curves.map((c, i) => {
      const m = new THREE.Mesh(pulseGeo, pulseMat);
      root.add(m);
      return { m, c, t: i * 0.27 };
    });

    // pointer parallax
    let tx = 0;
    let ty = 0;
    const onMove = (e: PointerEvent) => {
      const b = el.getBoundingClientRect();
      tx = ((e.clientX - b.left) / b.width - 0.5) * 0.5;
      ty = ((e.clientY - b.top) / b.height - 0.5) * 0.3;
    };
    window.addEventListener("pointermove", onMove);

    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / Math.max(1, h);
      // pull back far enough that the whole ring fits, whatever the panel shape
      camera.position.z = Math.max(9, 3.1 / (Math.tan((camera.fov / 2) * (Math.PI / 180)) * camera.aspect));
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(el);

    let raf = 0;
    const clock = new THREE.Clock();
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!visible) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const spin = reduce ? 0.02 : 0.18;
      root.rotation.y += dt * spin;
      root.rotation.x += (0.35 + ty - root.rotation.x) * 0.04;
      root.rotation.z += (tx * 0.4 - root.rotation.z) * 0.04;
      mc.scale.setScalar(1 + Math.sin(clock.elapsedTime * 1.6) * 0.015);
      for (const p of pulses) {
        p.t = (p.t + dt * 0.35) % 1;
        p.m.position.copy(p.c.getPointAt(p.t));
        p.m.scale.setScalar(0.6 + Math.sin(p.t * Math.PI) * 0.8);
      }
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      geos.forEach((g) => g.dispose());
      [sand, chrome, rose, tubeMat, pulseMat, dustMat].forEach((m) => m.dispose());
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [intensity]);

  return <div ref={host} className={className} aria-hidden="true" />;
}
