/* =========================================================================
   UNION 到着案内の地球（ドットの3D地球）
   もとのコード：Kanagawa Univ. ROUTES — Monochrome Dotted 3D Globe（UNION作成）
   サイトに組み込むために変えたところには「【サイト用】」と書いています。
   ・全画面ではなく、ページ内の枠（#globe）の大きさで描く
   ・Tailwind を使わず、ボタンなどの見た目はサイトのCSSで書き直し
   ・世界地図のデータはサイト内のファイル（data/land-50m.json）から読む
   ・マウスホイールでの拡大縮小は切る（ページのスクロールを邪魔しないため）
   ・「動きを減らす」設定の人には、自転を止めた状態で始める
   ・団体を選ぶと、その団体の航路を太く表示する（UnionGlobe.focus）
   ========================================================================= */
window.UnionGlobe = (function () {
  'use strict';

  let api = { ready: false, focus: () => {}, clear: () => {} };
  let pendingFocus = null;

  function init(container, opts = {}) {
    if (api.ready) return api;

    // 【サイト用】枠の中に、ラベル・凡例・操作ボタン・読み込み表示をつくる
    const EN = document.documentElement.lang === 'en', T = (ja, en) => EN ? en : ja;
    container.innerHTML = `
      <div class="globe-canvas" aria-hidden="true"></div>
      <div class="globe-labels" aria-hidden="true"></div>
      <div class="globe-legend"><span><i class="ln air"></i>${T('空路', 'Air route')}</span><span><i class="ln sea"></i>${T('航路', 'Sea route')}</span></div>
      <div class="globe-bar" role="group" aria-label="${T('地球の表示', 'Globe controls')}">
        <button type="button" data-k="air" aria-pressed="true"><i class="dot air"></i>${T('空路', 'Air')}</button>
        <button type="button" data-k="sea" aria-pressed="true"><i class="dot sea"></i>${T('航路', 'Sea')}</button>
        <span class="sep"></span>
        <button type="button" data-k="rotate" aria-pressed="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M4 12a8 8 0 0113.856-5.464M20 4v5h-5M20 12a8 8 0 01-13.856 5.464M4 20v-5h5"/></svg>${T('自転', 'Rotate')}</button>
        <button type="button" data-k="tokyo">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path stroke-linecap="round" d="M12 2v4m0 12v4M2 12h4m12 0h4"/></svg>${T('神奈川大学へ', 'Kanagawa Univ.')}</button>
      </div>
      <div class="globe-loading"><span class="spin"></span><p>${T('地形データを読み込み中...', 'Loading map data...')}</p></div>`;
    const canvasHost = container.querySelector('.globe-canvas');
    const labelsLayer = container.querySelector('.globe-labels');
    const loader = container.querySelector('.globe-loading');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const size = () => ({ w: container.clientWidth || 1, h: container.clientHeight || 1 });

    // =========================================================================
    // 1. GEOGRAPHIC CONSTANTS, DETAILED AIR ROUTES & WATER-ONLY SEA ROUTES
    // =========================================================================
    const GLOBE_RADIUS = 100;
    const DEST = { name: 'Kanagawa Univ.', lat: 35.4844, lon: 139.6218 };
    const YOKOHAMA_BAY = [35.45, 139.65];

    // 【サイト用】航路は、SNSで紹介した団体のデータ（build.py が出発地から作る）から描く
    //   乗り物は、団体の進み具合（stage）に合わせた位置で止まる
    const STOP = { 1: 0.06, 2: 0.25, 3: 0.55, 4: 0.97 };
    const ROUTES = (opts.routes || []).filter(r => r && r.waypoints && r.stage >= 1);
    const AIR_ROUTES = ROUTES.filter(r => r.mode === 'air').map(r => ({ name: r.label, lat: r.lat, lon: r.lon, maxAlt: 16, waypoints: r.waypoints, stage: r.stage }));
    const SEA_ROUTES = ROUTES.filter(r => r.mode === 'sea').map(r => ({ name: r.label, lat: r.lat, lon: r.lon, waypoints: r.waypoints, stage: r.stage }));

    // =========================================================================
    // 2. STATE & SPHERICAL MATH UTILITIES
    // =========================================================================
    const state = { showAir: true, showSea: true, autoRotate: !reduce, isDragging: false, cameraTween: null, focused: null, running: true };

    function latLonToVector3(lat, lon, radius = GLOBE_RADIUS) {
      const phi = (90 - lat) * (Math.PI / 180);
      const theta = (lon + 180) * (Math.PI / 180);
      return new THREE.Vector3(-radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta));
    }
    function slerpUnit(u1, u2, t) {
      const dot = THREE.MathUtils.clamp(u1.dot(u2), -1, 1);
      const omega = Math.acos(dot);
      if (omega < 1e-5) return u1.clone();
      const sinOmega = Math.sin(omega);
      const s1 = Math.sin((1 - t) * omega) / sinOmega;
      const s2 = Math.sin(t * omega) / sinOmega;
      return new THREE.Vector3().addScaledVector(u1, s1).addScaledVector(u2, s2).normalize();
    }

    // =========================================================================
    // 3. THREE.JS SCENE, HIGH-DPI RENDERER & ORBITCONTROLS
    // =========================================================================
    const scene = new THREE.Scene();
    const s0 = size();
    const camera = new THREE.PerspectiveCamera(38, s0.w / s0.h, 1, 1600);
    // 【サイト用】縦長の枠（スマホなど）でも地球の横幅が切れないよう、視野角を広げる
    function fitFov() {
      const a = camera.aspect;
      camera.fov = a >= 1 ? 38 : 2 * Math.atan(Math.tan(19 * Math.PI / 180) / a) * 180 / Math.PI;
    }
    fitFov(); camera.updateProjectionMatrix();
    camera.position.copy(latLonToVector3(24, 142, 278));

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(s0.w, s0.h);
    canvasHost.appendChild(renderer.domElement);

    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.enableZoom = false; // 【サイト用】ページのスクロールを奪わないように
    controls.minDistance = 148;
    controls.maxDistance = 440;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.8;
    controls.addEventListener('start', () => { state.cameraTween = null; state.isDragging = true; });
    controls.addEventListener('end', () => { state.isDragging = false; });

    const globeGroup = new THREE.Group();
    scene.add(globeGroup);
    const VIEW_LIGHT_DIR = new THREE.Vector3(0.56, 0.48, 0.67).normalize();

    scene.add(new THREE.AmbientLight(0xffffff, 0.52));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.05);
    keyLight.position.set(160, 140, 200);
    camera.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xdbeafe, 0.35);
    rimLight.position.set(-160, -60, -120);
    camera.add(rimLight);
    scene.add(camera);

    (function createStars() {
      const count = 600;
      const pos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const r = 520 + Math.random() * 440;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        pos[i * 3 + 2] = r * Math.cos(phi);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.0, transparent: true, opacity: 0.22 })));
    })();

    // =========================================================================
    // 4. SPHERICAL SHADED OCEAN BODY & DELICATE SILVER RIM HALO
    // =========================================================================
    const SHADE_VS = `
      varying vec3 vViewNormal;
      varying vec3 vMvPos;
      void main() {
        vViewNormal = normalize(normalMatrix * normalize(position));
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vMvPos = mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
      }`;
    (function createShadedSphereBody() {
      const sphereMat = new THREE.ShaderMaterial({
        uniforms: { uLightDir: { value: VIEW_LIGHT_DIR } },
        vertexShader: SHADE_VS,
        fragmentShader: `
          uniform vec3 uLightDir;
          varying vec3 vViewNormal;
          varying vec3 vMvPos;
          void main() {
            vec3 n = normalize(vViewNormal);
            vec3 viewDir = normalize(-vMvPos);
            float ndl = dot(n, uLightDir);
            float ndv = clamp(dot(n, viewDir), 0.0, 1.0);
            float diffuse = smoothstep(-0.35, 0.85, ndl);
            vec3 shadowColor = vec3(0.011, 0.014, 0.020);
            vec3 litColor    = vec3(0.088, 0.096, 0.112);
            vec3 baseColor   = mix(shadowColor, litColor, diffuse);
            vec3 halfVec = normalize(uLightDir + viewDir);
            float spec = pow(max(dot(n, halfVec), 0.0), 18.0) * 0.055 * diffuse;
            float fresnel = pow(1.0 - ndv, 3.8);
            float rimMask = 0.24 + 0.76 * smoothstep(-0.25, 0.75, ndl);
            vec3 rimColor = vec3(0.86, 0.90, 0.96) * fresnel * rimMask * 0.58;
            gl_FragColor = vec4(baseColor + spec + rimColor, 1.0);
          }`,
        depthWrite: true
      });
      globeGroup.add(new THREE.Mesh(new THREE.SphereGeometry(GLOBE_RADIUS - 0.25, 96, 96), sphereMat));

      const haloMat = new THREE.ShaderMaterial({
        uniforms: { uLightDir: { value: VIEW_LIGHT_DIR } },
        vertexShader: SHADE_VS,
        fragmentShader: `
          uniform vec3 uLightDir;
          varying vec3 vViewNormal;
          varying vec3 vMvPos;
          void main() {
            vec3 n = normalize(vViewNormal);
            vec3 viewDir = normalize(-vMvPos);
            float edge = pow(clamp(0.56 - dot(n, viewDir), 0.0, 1.0), 3.6);
            float lightSide = 0.30 + 0.70 * smoothstep(-0.3, 0.8, dot(n, uLightDir));
            gl_FragColor = vec4(0.92, 0.95, 1.0, edge * lightSide * 0.42);
          }`,
        blending: THREE.AdditiveBlending, side: THREE.BackSide, transparent: true, depthWrite: false
      });
      globeGroup.add(new THREE.Mesh(new THREE.SphereGeometry(GLOBE_RADIUS * 1.045, 72, 72), haloMat));
    })();

    // =========================================================================
    // 5. STRUCTURED HIGH-DENSITY DOT TOPOGRAPHY & SHARP COASTLINES (LAND-50M)
    // =========================================================================
    let dotMaterial = null;
    function buildDottedTopography(geojson) {
      const linePositions = [];
      const rCoast = GLOBE_RADIUS + 0.24;
      const maskW = 2048, maskH = 1024;
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = maskW; maskCanvas.height = maskH;
      const mCtx = maskCanvas.getContext('2d');
      mCtx.fillStyle = '#000000'; mCtx.fillRect(0, 0, maskW, maskH);
      mCtx.fillStyle = '#ffffff';

      function traceRingToMaskAndCoastline(ring) {
        if (!ring || ring.length < 2) return;
        for (let i = 0; i < ring.length; i++) {
          const [lon, lat] = ring[i];
          const x = ((lon + 180) / 360) * maskW;
          const y = ((90 - lat) / 180) * maskH;
          if (i === 0) mCtx.moveTo(x, y); else mCtx.lineTo(x, y);
          if (i > 0) {
            const [prevLon, prevLat] = ring[i - 1];
            if (Math.abs(lon - prevLon) < 90) {
              const p1 = latLonToVector3(prevLat, prevLon, rCoast);
              const p2 = latLonToVector3(lat, lon, rCoast);
              linePositions.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
            }
          }
        }
        mCtx.closePath();
      }
      function processPolygon(rings) { mCtx.beginPath(); rings.forEach(traceRingToMaskAndCoastline); mCtx.fill('evenodd'); }
      function traverse(geom) {
        if (!geom) return;
        if (geom.type === 'Polygon') processPolygon(geom.coordinates);
        else if (geom.type === 'MultiPolygon') geom.coordinates.forEach(processPolygon);
        else if (geom.type === 'GeometryCollection') geom.geometries.forEach(traverse);
      }
      if (geojson.type === 'FeatureCollection') geojson.features.forEach(f => traverse(f.geometry));
      else if (geojson.type === 'Feature') traverse(geojson.geometry);
      else traverse(geojson);

      const coastGeo = new THREE.BufferGeometry();
      coastGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
      const coastMat = new THREE.ShaderMaterial({
        uniforms: { uLightDir: { value: VIEW_LIGHT_DIR } },
        vertexShader: SHADE_VS,
        fragmentShader: `
          uniform vec3 uLightDir;
          varying vec3 vViewNormal;
          varying vec3 vMvPos;
          void main() {
            vec3 n = normalize(vViewNormal);
            vec3 viewDir = normalize(-vMvPos);
            float ndl = dot(n, uLightDir);
            float ndv = clamp(dot(n, viewDir), 0.0, 1.0);
            float diffuse = smoothstep(-0.32, 0.72, ndl);
            float fresnel = pow(1.0 - ndv, 2.8);
            float brightness = mix(0.20, 0.98, diffuse) + fresnel * 0.42;
            vec3 col = vec3(brightness * 0.96, brightness * 0.98, brightness);
            float alpha = mix(0.36, 0.92, diffuse) + fresnel * 0.20;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
          }`,
        transparent: true, depthWrite: false
      });
      globeGroup.add(new THREE.LineSegments(coastGeo, coastMat));

      const imgData = mCtx.getImageData(0, 0, maskW, maskH).data;
      const dotPositions = [];
      const rDots = GLOBE_RADIUS + 0.14;
      const latStep = 0.88;
      for (let lat = -88.5; lat <= 88.5; lat += latStep) {
        const cosLat = Math.max(0.08, Math.cos(lat * (Math.PI / 180)));
        const numLon = Math.max(8, Math.round((360 * cosLat) / latStep));
        const lonStep = 360 / numLon;
        for (let j = 0; j < numLon; j++) {
          const lon = -180 + (j + 0.5) * lonStep;
          const px = Math.min(maskW - 1, Math.max(0, Math.floor(((lon + 180) / 360) * maskW)));
          const py = Math.min(maskH - 1, Math.max(0, Math.floor(((90 - lat) / 180) * maskH)));
          if (imgData[(py * maskW + px) * 4] > 128) {
            const v = latLonToVector3(lat, lon, rDots);
            dotPositions.push(v.x, v.y, v.z);
          }
        }
      }
      const dotsGeo = new THREE.BufferGeometry();
      dotsGeo.setAttribute('position', new THREE.Float32BufferAttribute(dotPositions, 3));
      dotMaterial = new THREE.ShaderMaterial({
        uniforms: { uLightDir: { value: VIEW_LIGHT_DIR }, uPixelRatio: { value: pixelRatio } },
        vertexShader: `
          uniform float uPixelRatio;
          varying vec3 vViewNormal;
          varying vec3 vMvPos;
          void main() {
            vViewNormal = normalize(normalMatrix * normalize(position));
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            vMvPos = mvPosition.xyz;
            gl_Position = projectionMatrix * mvPosition;
            float size = 2.05 * uPixelRatio * (270.0 / max(100.0, -mvPosition.z));
            gl_PointSize = clamp(size, 1.5, 6.2);
          }`,
        fragmentShader: `
          uniform vec3 uLightDir;
          varying vec3 vViewNormal;
          varying vec3 vMvPos;
          void main() {
            float dist = length(gl_PointCoord - vec2(0.5));
            if (dist > 0.5) discard;
            float circleMask = 1.0 - smoothstep(0.32, 0.50, dist);
            vec3 n = normalize(vViewNormal);
            vec3 viewDir = normalize(-vMvPos);
            float ndl = dot(n, uLightDir);
            float ndv = clamp(dot(n, viewDir), 0.0, 1.0);
            float diffuse = smoothstep(-0.30, 0.74, ndl);
            float fresnel = pow(1.0 - ndv, 3.0);
            float lum = mix(0.16, 0.96, diffuse) + fresnel * 0.38;
            vec3 col = vec3(lum * 0.96, lum * 0.98, lum);
            float alpha = circleMask * clamp(mix(0.45, 0.95, diffuse) + fresnel * 0.22, 0.0, 1.0);
            gl_FragColor = vec4(col, alpha);
          }`,
        transparent: true, depthWrite: false
      });
      globeGroup.add(new THREE.Points(dotsGeo, dotMaterial));
    }

    function getFallbackGeoJSON() {
      return { type: 'FeatureCollection', features: [
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[130,31],[135,34],[141,36],[142,41],[145,44],[140,42],[136,37],[131,34],[130,31]]] } },
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-10,36],[0,51],[25,65],[60,70],[120,72],[165,64],[140,48],[122,38],[120,22],[105,10],[100,14],[77,8],[65,24],[45,14],[35,32],[12,44],[-10,36]]] } },
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-17,15],[10,36],[33,31],[50,12],[40,-10],[20,-35],[12,-15],[-17,15]]] } },
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-165,64],[-125,50],[-117,32],[-98,18],[-82,10],[-80,26],[-70,42],[-55,52],[-95,70],[-165,64]]] } },
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-80,10],[-60,8],[-35,-6],[-52,-34],[-68,-54],[-75,-18],[-80,10]]] } },
        { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[114,-22],[130,-12],[144,-12],[153,-28],[146,-38],[130,-32],[115,-34],[114,-22]]] } }
      ] };
    }
    async function loadWorldMap() {
      // 【サイト用】地図データはサイト内のファイルから読む（外部への読み込みは公開先によって止められるため）
      const urls = ['/data/land-50m.json', 'https://cdn.jsdelivr.net/npm/world-atlas@2/land-50m.json'];
      for (const url of urls) {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const topo = await res.json();
          buildDottedTopography(topojson.feature(topo, topo.objects.land || topo.objects.countries));
          return;
        } catch (err) { console.warn('Map fetch failed for', url, err); }
      }
      buildDottedTopography(getFallbackGeoJSON());
    }

    // =========================================================================
    // 6. TOKYO PULSING BEACON & 3D MINIATURE AIRPLANE / CONTAINER SHIP MODELS
    // =========================================================================
    function createGlowTexture(innerRGBA, outerRGBA) {
      const sz = 64, c = document.createElement('canvas');
      c.width = sz; c.height = sz;
      const ctx = c.getContext('2d');
      const grad = ctx.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
      grad.addColorStop(0, innerRGBA); grad.addColorStop(0.38, outerRGBA); grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad; ctx.fillRect(0, 0, sz, sz);
      return new THREE.CanvasTexture(c);
    }
    const cyanGlowTex = createGlowTexture('rgba(255,255,255,1)', 'rgba(56,189,248,0.62)');
    const amberGlowTex = createGlowTexture('rgba(255,251,235,1)', 'rgba(251,191,36,0.65)');

    const pulseRings = [];
    (function createDestinationBeacon() {
      const pos = latLonToVector3(DEST.lat, DEST.lon, GLOBE_RADIUS + 0.42);
      const normal = pos.clone().normalize();
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 18), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      core.position.copy(pos);
      globeGroup.add(core);
      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.88, 48),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false }));
        ring.position.copy(pos.clone().addScaledVector(normal, 0.22));
        ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
        ring.userData = { phase: i * 0.5 };
        globeGroup.add(ring);
        pulseRings.push(ring);
      }
    })();

    function createAirplaneModel() {
      const group = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x38bdf8, emissiveIntensity: 0.42, roughness: 0.25, metalness: 0.15 });
      const accentMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 0.75, roughness: 0.2 });
      const fuselageGeo = new THREE.CylinderGeometry(0.20, 0.30, 2.7, 8); fuselageGeo.rotateX(Math.PI / 2);
      group.add(new THREE.Mesh(fuselageGeo, bodyMat));
      const noseGeo = new THREE.ConeGeometry(0.20, 0.85, 8); noseGeo.rotateX(Math.PI / 2); noseGeo.translate(0, 0, 1.75);
      group.add(new THREE.Mesh(noseGeo, bodyMat));
      const wingShape = new THREE.Shape();
      wingShape.moveTo(0, 0.52); wingShape.lineTo(2.1, -0.42); wingShape.lineTo(2.0, -0.74); wingShape.lineTo(0, -0.18);
      wingShape.lineTo(-2.0, -0.74); wingShape.lineTo(-2.1, -0.42); wingShape.closePath();
      const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.08, bevelEnabled: false }); wingGeo.rotateX(Math.PI / 2); wingGeo.translate(0, 0.04, 0.15);
      group.add(new THREE.Mesh(wingGeo, bodyMat));
      const tailShape = new THREE.Shape();
      tailShape.moveTo(0, 0.2); tailShape.lineTo(0.82, -0.24); tailShape.lineTo(0.76, -0.40); tailShape.lineTo(0, -0.14);
      tailShape.lineTo(-0.76, -0.40); tailShape.lineTo(-0.82, -0.24); tailShape.closePath();
      const tailGeo = new THREE.ExtrudeGeometry(tailShape, { depth: 0.06, bevelEnabled: false }); tailGeo.rotateX(Math.PI / 2); tailGeo.translate(0, 0.05, -1.12);
      group.add(new THREE.Mesh(tailGeo, accentMat));
      const finShape = new THREE.Shape();
      finShape.moveTo(0, 0); finShape.lineTo(0.62, 0); finShape.lineTo(0.16, 0.82); finShape.lineTo(-0.08, 0.82); finShape.closePath();
      const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.06, bevelEnabled: false }); finGeo.rotateY(-Math.PI / 2); finGeo.translate(0.03, 0.10, -1.40);
      group.add(new THREE.Mesh(finGeo, accentMat));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: cyanGlowTex, color: 0x7dd3fc, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(4.8, 4.8, 1);
      group.add(halo);
      group.scale.setScalar(1.05);
      return group;
    }
    function createShipModel() {
      const group = new THREE.Group();
      const hullMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.45, roughness: 0.35 });
      const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfef3c7, emissiveIntensity: 0.28, roughness: 0.3 });
      const cargoMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xb45309, emissiveIntensity: 0.35, roughness: 0.4 });
      const hullShape = new THREE.Shape();
      hullShape.moveTo(0, 1.82); hullShape.lineTo(0.52, 0.82); hullShape.lineTo(0.52, -1.52); hullShape.lineTo(-0.52, -1.52); hullShape.lineTo(-0.52, 0.82); hullShape.closePath();
      const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 0.46, bevelEnabled: false }); hullGeo.rotateX(Math.PI / 2); hullGeo.translate(0, 0.46, 0);
      group.add(new THREE.Mesh(hullGeo, hullMat));
      const cargo1 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.36, 0.92), cargoMat); cargo1.position.set(0, 0.64, 0.42); group.add(cargo1);
      const cargo2 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.30, 0.70), whiteMat); cargo2.position.set(0, 0.61, -0.44); group.add(cargo2);
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.74, 0.42), whiteMat); bridge.position.set(0, 0.82, -1.10); group.add(bridge);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: amberGlowTex, color: 0xfcd34d, transparent: true, opacity: 0.66, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(4.5, 4.5, 1); halo.position.set(0, 0.28, -0.2);
      group.add(halo);
      group.scale.setScalar(1.0);
      return group;
    }

    // =========================================================================
    // 7. BUILD SLERP-ACCURATE AIR & SEA ROUTES + IN-TRANSIT VEHICLES
    // =========================================================================
    const airRoot = new THREE.Group();
    const seaRoot = new THREE.Group();
    globeGroup.add(airRoot);
    globeGroup.add(seaRoot);
    const vehicles = [];
    const TRAIL_SEGMENTS = 24;

    function createTrailLine(headHex) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_SEGMENTS * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_SEGMENTS * 3), 3));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
      line.frustumCulled = false;
      return { line, headColor: new THREE.Color(headHex) };
    }
    function buildSlerpCurve(waypoints, radius, maxAltitude = 0) {
      const units = waypoints.map(([lat, lon]) => latLonToVector3(lat, lon, 1).normalize());
      const segAngles = [];
      let totalAngle = 0;
      for (let i = 0; i < units.length - 1; i++) {
        const ang = Math.acos(THREE.MathUtils.clamp(units[i].dot(units[i + 1]), -1, 1));
        segAngles.push(ang); totalAngle += ang;
      }
      const pts = [];
      let accAngle = 0;
      for (let i = 0; i < units.length - 1; i++) {
        const ang = segAngles[i];
        const steps = Math.max(4, Math.ceil(ang * 42));
        for (let s = 0; s < steps; s++) {
          const localT = s / steps;
          const globalT = (accAngle + localT * ang) / totalAngle;
          const alt = maxAltitude > 0 ? Math.sin(globalT * Math.PI) * maxAltitude : 0;
          pts.push(slerpUnit(units[i], units[i + 1], localT).multiplyScalar(radius + alt));
        }
        accAngle += ang;
      }
      pts.push(units[units.length - 1].clone().multiplyScalar(radius));
      const rawCurve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.25);
      if (maxAltitude === 0) {
        const surfacePts = rawCurve.getPoints(Math.min(360, pts.length * 2)).map(p => p.normalize().multiplyScalar(radius));
        return new THREE.CatmullRomCurve3(surfacePts, false, 'centripetal', 0.2);
      }
      return rawCurve;
    }

    function buildAirRoutes() {
      const rBase = GLOBE_RADIUS + 0.55;
      AIR_ROUTES.forEach(route => {
        const curve = buildSlerpCurve(route.waypoints, rBase, route.maxAlt);
        const guideLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(120)),
          new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 2.2, gapSize: 2.0, transparent: true, opacity: 0.34 }));
        guideLine.computeLineDistances();
        airRoot.add(guideLine);
        const originDot = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 12), new THREE.MeshBasicMaterial({ color: 0x7dd3fc }));
        originDot.position.copy(latLonToVector3(route.lat, route.lon, rBase));
        airRoot.add(originDot);
        {
          const plane = createAirplaneModel(); airRoot.add(plane);
          const trail = createTrailLine(0x38bdf8); airRoot.add(trail.line);
          vehicles.push({ type: 'air', mesh: plane, curve, trail, trailSpan: 0.075, progress: 0.02, target: STOP[route.stage] ?? 0.06, baseScale: 1.05 });
        }
      });
    }
    function buildSeaRoutes() {
      const rSea = GLOBE_RADIUS + 0.52;
      SEA_ROUTES.forEach(route => {
        const curve = buildSlerpCurve(route.waypoints, rSea, 0);
        const guideLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(220)),
          new THREE.LineDashedMaterial({ color: 0xfbbf24, dashSize: 1.6, gapSize: 2.0, transparent: true, opacity: 0.38 }));
        guideLine.computeLineDistances();
        seaRoot.add(guideLine);
        const portDot = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 12), new THREE.MeshBasicMaterial({ color: 0xfcd34d }));
        portDot.position.copy(latLonToVector3(route.lat, route.lon, rSea));
        seaRoot.add(portDot);
        {
          const ship = createShipModel(); seaRoot.add(ship);
          const trail = createTrailLine(0xfbbf24); seaRoot.add(trail.line);
          vehicles.push({ type: 'sea', mesh: ship, curve, trail, trailSpan: 0.042, progress: 0.02, target: STOP[route.stage] ?? 0.06, baseScale: 1.0 });
        }
      });
    }
    buildAirRoutes();
    buildSeaRoutes();

    // =========================================================================
    // 8. CRISP 2D PROJECTED CITY LABELS
    // =========================================================================
    const labelItems = [];
    function addLabel(name, lat, lon, kind) {
      const el = document.createElement('div');
      el.className = `city-label ${kind === 'dest' ? 'is-tokyo' : kind === 'focus' ? 'is-focus' : 'is-origin'}`;
      el.textContent = name;
      labelsLayer.appendChild(el);
      const item = { el, isTokyo: kind === 'dest', isFocus: kind === 'focus', localPos: latLonToVector3(lat, lon, GLOBE_RADIUS + (kind === 'dest' ? 1.8 : 1.6)) };
      labelItems.push(item);
      return item;
    }
    (function initLabels() {
      const uniqueOrigins = new Map();
      AIR_ROUTES.forEach(h => uniqueOrigins.set(h.name, h));
      SEA_ROUTES.forEach(s => { if (!uniqueOrigins.has(s.name)) uniqueOrigins.set(s.name, s); });
      addLabel(DEST.name, DEST.lat, DEST.lon, 'dest');
      uniqueOrigins.forEach(o => addLabel(o.name, o.lat, o.lon, 'origin'));
    })();

    const camDir = new THREE.Vector3(), worldPos = new THREE.Vector3(), projVec = new THREE.Vector3();
    function updateLabels() {
      const { w, h } = size();
      camDir.copy(camera.position).normalize();
      labelItems.forEach(item => {
        worldPos.copy(item.localPos).applyMatrix4(globeGroup.matrixWorld);
        const dot = worldPos.clone().normalize().dot(camDir);
        if (dot < 0.16) { item.el.style.opacity = '0'; return; }
        projVec.copy(worldPos).project(camera);
        const x = (projVec.x * 0.5 + 0.5) * w;
        const y = (-projVec.y * 0.5 + 0.5) * h;
        item.el.style.transform = `translate(-50%, -125%) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        const dimmed = state.focused && !item.isTokyo && !item.isFocus;
        item.el.style.opacity = (item.isTokyo || item.isFocus) ? '1' : String(Math.min(dimmed ? 0.3 : 0.84, (dot - 0.16) * 2.1));
      });
    }

    // =========================================================================
    // 9. MINIMAL 4-BUTTON UI CONTROLS（【サイト用】見た目はサイトのCSS）
    // =========================================================================
    const btn = k => container.querySelector(`.globe-bar [data-k="${k}"]`);
    btn('air').addEventListener('click', () => { state.showAir = !state.showAir; airRoot.visible = state.showAir; btn('air').setAttribute('aria-pressed', state.showAir); });
    btn('sea').addEventListener('click', () => { state.showSea = !state.showSea; seaRoot.visible = state.showSea; btn('sea').setAttribute('aria-pressed', state.showSea); });
    btn('rotate').setAttribute('aria-pressed', state.autoRotate);
    btn('rotate').addEventListener('click', () => { state.autoRotate = !state.autoRotate; btn('rotate').setAttribute('aria-pressed', state.autoRotate); });
    function tweenTo(lat, lon, dist) {
      const targetLocal = latLonToVector3(lat, lon, dist);
      const targetWorld = targetLocal.applyAxisAngle(new THREE.Vector3(0, 1, 0), globeGroup.rotation.y);
      state.cameraTween = { start: camera.position.clone(), end: targetWorld, t: reduce ? 0.999 : 0 };
    }
    btn('tokyo').addEventListener('click', () => tweenTo(26, 140, 232));

    function resize() {
      const { w, h } = size();
      const pr = Math.min(window.devicePixelRatio || 1, 2);
      camera.aspect = w / h; fitFov(); camera.updateProjectionMatrix();
      renderer.setPixelRatio(pr); renderer.setSize(w, h);
      if (dotMaterial) dotMaterial.uniforms.uPixelRatio.value = pr;
    }
    new ResizeObserver(resize).observe(container);

    // =========================================================================
    // 【サイト用】選んだ団体の航路を太く表示する
    // =========================================================================
    const focusRoot = new THREE.Group();
    globeGroup.add(focusRoot);
    let focusVehicle = null, focusLabel = null;
    function setDemoDim(on) {
      [airRoot, seaRoot].forEach(root => root.traverse(o => {
        if (o.material && o.material.opacity !== undefined) {
          if (o.userData.baseOpacity === undefined) o.userData.baseOpacity = o.material.opacity;
          o.material.transparent = true;
          o.material.opacity = on ? o.userData.baseOpacity * 0.25 : o.userData.baseOpacity;
        }
      }));
    }
    function clearFocus() {
      while (focusRoot.children.length) {
        const c = focusRoot.children.pop();
        c.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      }
      if (focusVehicle) { vehicles.splice(vehicles.indexOf(focusVehicle), 1); focusVehicle = null; }
      if (focusLabel) { focusLabel.el.remove(); labelItems.splice(labelItems.indexOf(focusLabel), 1); focusLabel = null; }
      state.focused = null;
      setDemoDim(false);
    }
    function focus(route) {
      clearFocus();
      if (!route) return;
      const isAir = route.mode === 'air';
      const r = GLOBE_RADIUS + (isAir ? 0.55 : 0.52);
      const curve = buildSlerpCurve(route.waypoints, r, isAir ? 16 : 0);
      const color = isAir ? 0x7dd3fc : 0xfcd34d;
      // 太い航路（チューブ）
      focusRoot.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 260, 0.42, 8, false),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false })));
      focusRoot.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 260, 1.1, 8, false),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })));
      const od = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 16), new THREE.MeshBasicMaterial({ color }));
      od.position.copy(latLonToVector3(route.lat, route.lon, r));
      focusRoot.add(od);
      // 乗り物を1つ走らせる
      const mesh = isAir ? createAirplaneModel() : createShipModel();
      const trail = createTrailLine(isAir ? 0x38bdf8 : 0xfbbf24);
      focusRoot.add(mesh); focusRoot.add(trail.line);
      // 【サイト用】団体の進み具合に合わせて、乗り物を航路の途中で止める
      //   搭乗・乗船＝出発地 → 出発・出航＝少し進んだところ → 飛行中・航行中＝半分あたり → 到着＝神奈川大学
      const target = STOP[route.stage] !== undefined ? STOP[route.stage] : 0.06;
      focusVehicle = { type: route.mode, mesh, curve, trail, trailSpan: isAir ? 0.075 : 0.042, progress: 0.02, target, baseScale: isAir ? 1.3 : 1.25 };
      vehicles.push(focusVehicle);
      focusLabel = addLabel(route.label, route.lat, route.lon, 'focus');
      state.focused = route;
      setDemoDim(true);
      // 出発地と神奈川大学の中間あたりが見えるように向ける
      const mid = latLonToVector3(route.lat, route.lon, 1).normalize().add(latLonToVector3(DEST.lat, DEST.lon, 1).normalize());
      if (mid.length() < 0.2) mid.copy(latLonToVector3(DEST.lat, DEST.lon, 1));
      mid.normalize();
      const lat = 90 - Math.acos(mid.y) * 180 / Math.PI;
      const lon = Math.atan2(mid.z, -mid.x) * 180 / Math.PI - 180;
      const ang = Math.acos(THREE.MathUtils.clamp(latLonToVector3(route.lat, route.lon, 1).normalize().dot(latLonToVector3(DEST.lat, DEST.lon, 1).normalize()), -1, 1));
      tweenTo(lat, lon, Math.min(430, 280 + ang * 70));
    }

    // =========================================================================
    // 10. ANIMATION LOOP (ROTATION, CRUISING VEHICLES & TRAILS)
    // =========================================================================
    const upVec = new THREE.Vector3(), forwardVec = new THREE.Vector3(), rightVec = new THREE.Vector3(), trueUpVec = new THREE.Vector3();
    const basisMat = new THREE.Matrix4(), trailPt = new THREE.Vector3();
    let lastTime = performance.now();

    function updateVehicles(dt) {
      vehicles.forEach(v => {
        if (v.target !== undefined) {
          // 決まった位置まで進んで止まる（動きを減らす設定なら最初からその位置）
          v.progress = reduce ? v.target : v.progress + (v.target - v.progress) * Math.min(1, dt * 1.6);
        } else {
          v.progress += dt * v.speed;
          if (v.progress > 0.96) v.progress = 0.03;
        }
        const p = Math.min(0.985, Math.max(0.005, v.progress));
        const pos = v.curve.getPointAt(p);
        const tangent = v.curve.getTangentAt(p).normalize();
        let edgeFactor = 1.0;
        if (v.target !== undefined) edgeFactor = 1.0;
        else if (p < 0.08) edgeFactor = Math.max(0.01, (p - 0.03) / 0.05);
        else if (p > 0.90) edgeFactor = Math.max(0.01, (0.96 - p) / 0.06);
        v.mesh.position.copy(pos);
        v.mesh.scale.setScalar(v.baseScale * edgeFactor);
        upVec.copy(pos).normalize();
        forwardVec.copy(tangent);
        rightVec.crossVectors(upVec, forwardVec).normalize();
        trueUpVec.crossVectors(forwardVec, rightVec).normalize();
        basisMat.makeBasis(rightVec, trueUpVec, forwardVec);
        v.mesh.quaternion.setFromRotationMatrix(basisMat);
        const posAttr = v.trail.line.geometry.attributes.position;
        const colAttr = v.trail.line.geometry.attributes.color;
        const headCol = v.trail.headColor;
        for (let i = 0; i < TRAIL_SEGMENTS; i++) {
          const frac = i / (TRAIL_SEGMENTS - 1);
          v.curve.getPointAt(Math.max(0.001, p - frac * Math.min(v.trailSpan, p)), trailPt);
          posAttr.setXYZ(i, trailPt.x, trailPt.y, trailPt.z);
          const intensity = Math.pow(1 - frac, 1.8) * edgeFactor;
          colAttr.setXYZ(i, headCol.r * intensity, headCol.g * intensity, headCol.b * intensity);
        }
        posAttr.needsUpdate = true; colAttr.needsUpdate = true;
      });
    }

    function animate(now) {
      requestAnimationFrame(animate);
      // 【サイト用】画面に見えていないときは描かない（電池と処理の節約）
      if (!state.running) { lastTime = now; return; }
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      if (state.autoRotate && !state.isDragging && !state.cameraTween && !state.focused) globeGroup.rotation.y += dt * 0.045;
      if (state.cameraTween) {
        state.cameraTween.t = Math.min(1, state.cameraTween.t + dt * 1.45);
        const ease = 1 - Math.pow(1 - state.cameraTween.t, 3);
        camera.position.lerpVectors(state.cameraTween.start, state.cameraTween.end, ease);
        if (state.cameraTween.t >= 1) state.cameraTween = null;
      }
      controls.update();
      pulseRings.forEach(ring => {
        ring.userData.phase = (ring.userData.phase + dt * 0.34) % 1;
        const ph = ring.userData.phase;
        const s = 1 + ph * 2.1;
        ring.scale.set(s, s, 1);
        ring.material.opacity = (1 - ph) * 0.65;
      });
      updateVehicles(dt);
      globeGroup.updateMatrixWorld();
      renderer.render(scene, camera);
      updateLabels();
    }

    new IntersectionObserver(es => { state.running = es[0].isIntersecting && !document.hidden; }).observe(container);
    document.addEventListener('visibilitychange', () => { if (document.hidden) state.running = false; else state.running = container.getBoundingClientRect().bottom > 0; });

    (async function start() {
      await loadWorldMap();
      updateVehicles(0);
      loader.style.opacity = '0';
      setTimeout(() => (loader.style.display = 'none'), 450);
      requestAnimationFrame(animate);
    })();

    api = { ready: true, focus, clear: clearFocus };
    if (pendingFocus !== null) { const p = pendingFocus; pendingFocus = null; p ? focus(p) : clearFocus(); }
    return api;
  }

  return {
    init,
    focus(route) { if (api.ready) api.focus(route); else pendingFocus = route; },
    clear() { if (api.ready) api.clear(); else pendingFocus = false; }
  };
})();
