import * as THREE from 'three';

export interface OceanVisual {
  oceanMesh: THREE.Mesh;
  skyMesh: THREE.Mesh;
  sunDirection: THREE.Vector3;
  update: (
    cameraPos: THREE.Vector3,
    simTime: number,
    stormIntensity: number,
    scene: THREE.Scene,
    sunLight: THREE.DirectionalLight,
    hemiLight: THREE.HemisphereLight,
    shipAPos: { x: number; z: number },
    shipBPos: { x: number; z: number }, hullA: THREE.Object3D, hullB: THREE.Object3D
  ) => void;
  dispose: () => void;
}

const _skyClearTop = new THREE.Color('#1f5fa0');
const _skyClearMid = new THREE.Color('#5a9fd0');
const _skyClearHorizon = new THREE.Color('#fee1ba');
const _skyStormTop = new THREE.Color('#182430');
const _skyStormMid = new THREE.Color('#304352');
const _skyStormHorizon = new THREE.Color('#637785');

const _fogClear = new THREE.Color('#bfd7e4');
const _fogStorm = new THREE.Color('#5f7380');

const _sunClear = new THREE.Color('#ffdfa7');
const _sunStorm = new THREE.Color('#a4b9cc');

const sunset=new THREE.Color(0xff8954),dusk=new THREE.Color(0xe57b69),moon=new THREE.Color(0x7098d5);
const _tmpTop = new THREE.Color();
const _tmpMid = new THREE.Color();
const _tmpHorizon = new THREE.Color();
const _tmpFog = new THREE.Color();
const _tmpSun = new THREE.Color();

/**
 * Generates a rich sunlit maritime PMREM reflection environment (warm solar disc + azure sky + deep ocean bounce)
 * so brass, cast iron, wet timber, and glass reflect authentic ocean sunlight instead of flat studio grey.
 */
export function buildMaritimeEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const envScene = new THREE.Scene();
  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        vec3 sunDir = normalize(vec3(0.52, 0.48, 0.70));
        vec3 skyTop = vec3(0.14, 0.42, 0.76);
        vec3 skyHor = vec3(0.76, 0.86, 0.93);
        vec3 seaCol = vec3(0.04, 0.16, 0.24);

        vec3 col = vDir.y >= 0.0
          ? mix(skyHor, skyTop, pow(vDir.y, 0.55))
          : mix(skyHor * 0.45, seaCol, pow(-vDir.y, 0.4));

        float sunDot = max(0.0, dot(vDir, sunDir));
        col += vec3(1.0, 0.91, 0.72) * pow(sunDot, 24.0) * 1.6;
        col += vec3(1.0, 0.96, 0.85) * smoothstep(0.992, 0.999, sunDot) * 6.0;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();
  return envTex;
}

/**
 * Creates a GPU-accelerated GLSL realistic ocean surface synced 1:1 with src/shared/ocean.ts
 * wave equations (for exact buoyancy alignment), featuring:
 *  - Dual-layer procedural FBM micro-ripple normal perturbation
 *  - Schlick Fresnel sky reflections + glinting GGX sun specular path
 *  - Subsurface emerald-turquoise scattering through backlit wave crests
 *  - Dynamic foam lace on storm crests and hull wakes
 *  - Atmospheric Rayleigh/Mie sky dome with glowing sun disc & drifting layered clouds
 */
export function createOceanAndSky(): OceanVisual {
  const size = 540;
  const segments = 160;
  const oceanGeo = new THREE.PlaneGeometry(size, size, segments, segments);
  oceanGeo.rotateX(-Math.PI / 2);
  // Dense center and progressively larger far cells keep the square boundary beyond fog.
  const points=oceanGeo.attributes.position;
  const stretch=(x:number)=>x+Math.sign(x)*Math.pow(Math.max(0,Math.abs(x)-125)/145,3)*1350;
  for(let i=0;i<points.count;i++)points.setXYZ(i,stretch(points.getX(i)),0,stretch(points.getZ(i)));

  const sunDirection = new THREE.Vector3(0.55, 0.42, 0.72).normalize();

  const oceanMat = new THREE.ShaderMaterial({
    uniforms: {
      uDetail:{value:2},
      uNight: {value:0},
      uTime: { value: 0 },
      uStorm: { value: 0.14 },
      uSunDir: { value: sunDirection.clone() },
      uSunColor: { value: _sunClear.clone() },
      uSkyTop: { value: _skyClearTop.clone() },
      uSkyHorizon: { value: _skyClearHorizon.clone() },
      uFogColor: { value: _fogClear.clone() },
      uFogDensity: { value: 0.0022 },
      cut: {value:0},
      uSpeed: {value:new THREE.Vector2()},
      inverseA: { value: new THREE.Matrix4() },
      inverseB: { value: new THREE.Matrix4() },
      uShipA: { value: new THREE.Vector2(0, 0) },
      uShipB: { value: new THREE.Vector2(58, -42) },
    },
    vertexShader: `
      uniform float cut;
      uniform mat4 inverseA;
      uniform mat4 inverseB;
      uniform float uNight;
      uniform float uTime;
      uniform float uStorm;

      varying vec3 vWorldPos;
      varying vec3 vWaveNormal;
      varying float vWaveHeight;
      varying float vCrest;

      // Exact match with src/shared/ocean.ts so ships float flush on rendered swells
      float evalWave(vec2 xz, float time, float storm, out vec2 grad) {
        float scale = 0.55 + storm * 1.6;
        float speedMul = 1.0 + storm * 0.35;
        float y = 0.0;
        grad = vec2(0.0);

        // Wave 0
        {
          vec2 dir = vec2(0.86, 0.51);
          float k = 6.2831853 / 46.0;
          float amp = 0.42 * scale;
          float ph = dot(xz, dir) * k - time * 1.05 * speedMul + 0.0;
          float s = sin(ph);
          float c = cos(ph);
          y += amp * (s + 0.16 * storm * (s * s - 0.5));
          float d = amp * k * (c + 0.32 * storm * s * c);
          grad += dir * d;
        }
        // Wave 1
        {
          vec2 dir = vec2(-0.45, 0.89);
          float k = 6.2831853 / 29.0;
          float amp = 0.28 * scale;
          float ph = dot(xz, dir) * k - time * 1.32 * speedMul + 1.4;
          float s = sin(ph);
          float c = cos(ph);
          y += amp * (s + 0.16 * storm * (s * s - 0.5));
          float d = amp * k * (c + 0.32 * storm * s * c);
          grad += dir * d;
        }
        // Wave 2
        {
          vec2 dir = vec2(0.25, -0.97);
          float k = 6.2831853 / 17.5;
          float amp = 0.14 * scale;
          float ph = dot(xz, dir) * k - time * 1.68 * speedMul + 2.7;
          float s = sin(ph);
          float c = cos(ph);
          y += amp * (s + 0.16 * storm * (s * s - 0.5));
          float d = amp * k * (c + 0.32 * storm * s * c);
          grad += dir * d;
        }
        // Wave 3
        {
          vec2 dir = vec2(-0.92, -0.39);
          float k = 6.2831853 / 11.0;
          float amp = 0.08 * scale;
          float ph = dot(xz, dir) * k - time * 2.05 * speedMul + 4.1;
          float s = sin(ph);
          float c = cos(ph);
          y += amp * (s + 0.16 * storm * (s * s - 0.5));
          float d = amp * k * (c + 0.32 * storm * s * c);
          grad += dir * d;
        }
        return y;
      }

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vec2 grad;
        float h = evalWave(worldPos.xz, uTime, uStorm, grad);
        worldPos.y = h;
        // Reveal the inspection side without leaving holes in the sea.
        if(cut>0.){
          mat4 invShip = cut<1.5 ? inverseA : inverseB;
          vec3 p=(invShip*worldPos).xyz;
          float mask=smoothstep(-6.,1.,p.x)*(1.-smoothstep(20.,42.,p.x))
                     *(1.-smoothstep(14.,23.,abs(p.z)));
          worldPos.y -= mask*max(0.,p.y+2.42-.13*h)/max(.6,invShip[1][1]);
        }

        vWorldPos = worldPos.xyz;
        vWaveHeight = h;
        vWaveNormal = normalize(vec3(-grad.x, 1.0, -grad.y));
        vCrest = clamp((h + 0.4) / (1.35 + uStorm * 1.35), 0.0, 1.0);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uDetail;
      uniform float uNight;
      uniform float uTime;
      uniform float uStorm;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float cut;
      uniform vec2 uSpeed;
      uniform mat4 inverseA;
      uniform mat4 inverseB;
      bool insideHold(vec3 p){
        if(abs(p.z)>14.9 || p.y < -2.2 || p.y > 2.25) return false;
        float t=(p.z+15.5)/31.;
        float beam=4.3;
        if(t<0.28) beam*=pow(sin(t*5.60999),0.78);
        if(t>0.78) beam*=1.-0.22*pow((t-0.78)/0.22,2.);
        float width=beam*(0.56+0.48*sin((p.y+2.25)*0.5087));
        return abs(p.x)<width-0.18;
      }
      uniform vec2 uShipA;
      uniform vec2 uShipB;

      varying vec3 vWorldPos;
      varying vec3 vWaveNormal;
      varying float vWaveHeight;
      varying float vCrest;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm3(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 3; i++) {
          v += a * noise(p);
          p = rot * p * 2.04;
          a *= 0.5;
        }
        return v;
      }

      float wake(vec3 p,float knots,float n){
        float speed=smoothstep(0.1,9.,abs(knots));
        float aft=max(0.,p.z-12.);
        float track=abs(p.x)-3.65-.29*aft-.38*sin(1.6*p.z-uTime*4.);
        float trail=(1.-smoothstep(.08,1.8+aft*.095,abs(track)))*smoothstep(7.,15.,p.z)
                    *(1.-smoothstep(12.,26.+speed*62.,p.z));
        float bow=(1.-smoothstep(.05,1.28,abs(abs(p.x)-.52*(p.z+15.6))))*
                  smoothstep(-16.,-13.,p.z)*(1.-smoothstep(-9.,-4.,p.z));
        float churn=(1.-smoothstep(.5,4.6,abs(p.x)))*smoothstep(14.,16.,p.z)*(1.-smoothstep(17.,39.,p.z));
        float lace=smoothstep(.2,.69,n+.15*sin(p.z*3.-uTime*5.+n*23.));
        return (trail+bow+.72*churn)*(.16+.94*speed)*(.25+lace);
      }
      void main() {
        if(insideHold((inverseA*vec4(vWorldPos,1.)).xyz) ||
           insideHold((inverseB*vec4(vWorldPos,1.)).xyz)) discard;
        vec3 viewVec = cameraPosition - vWorldPos;
        float dist = length(viewVec);
        vec3 V = viewVec / max(dist, 0.001);

        // Distance fade for micro-ripples prevents horizon aliasing and saves far ALU
        float detailFade = 1.0 - smoothstep(45.0, 185.0 + 45.0*uDetail, dist);

        // Dual-layer animated capillary micro-ripple normal map
        vec2 uv1 = vWorldPos.xz * 0.24 + vec2(uTime * 0.36, uTime * 0.22);
        vec2 uv2 = vWorldPos.xz * 0.58 + vec2(-uTime * 0.44, uTime * 0.31);
        float e = 0.14;
        float n1 = fbm3(uv1);
        float r0 = n1 * 0.6 + fbm3(uv2) * 0.4;
        vec3 N = vWaveNormal;
        if (uDetail > 0.5 && detailFade > 0.01) {
          float rx = fbm3(uv1 + vec2(e, 0.0)) * 0.6 + fbm3(uv2 + vec2(e, 0.0)) * 0.4;
          float rz = fbm3(uv1 + vec2(0.0, e)) * 0.6 + fbm3(uv2 + vec2(0.0, e)) * 0.4;
          float rippleStr = (0.34 + uStorm * 0.32) * detailFade;
          N = normalize(vWaveNormal + vec3((r0 - rx) * rippleStr * 4.5, 0.0, (r0 - rz) * rippleStr * 4.5));
        }

        // Schlick Fresnel (physical water IOR = 1.333 -> F0 = 0.02)
        float NdotV = max(dot(N, V), 0.001);
        float fresnel = 0.02 + 0.98 * pow(1.0 - NdotV, 4.6);

        // Deep maritime water absorption vs turquoise subsurface scatter
        vec3 deepClear = vec3(0.005, 0.052, 0.098);
        vec3 shallowClear = vec3(0.024, 0.25, 0.245);
        vec3 deepStorm = vec3(0.018, 0.062, 0.095);
        vec3 shallowStorm = vec3(0.075, 0.165, 0.195);

        vec3 deepCol = mix(deepClear, deepStorm, uStorm);
        vec3 shallowCol = mix(shallowClear, shallowStorm, uStorm);
        vec3 waterBody = mix(deepCol, shallowCol, clamp(vCrest * 0.85, 0.0, 1.0));

        // Subsurface scattering through backlit wave crests
        vec3 sssDir = normalize(uSunDir + N * 0.45);
        float sss = pow(clamp(dot(V, -sssDir), 0.0, 1.0), 3.0) * vCrest * (1.0 - uStorm * 0.65);
        waterBody += vec3(0.04, 0.42, 0.44) * sss * 0.85;

        // Reflected sky & horizon luminance
        vec3 R = reflect(-V, N);
        float reflH = clamp(R.y, 0.0, 1.0);
        vec3 skyRefl = mix(uSkyHorizon, uSkyTop, pow(reflH, 0.55));
        if(uDetail>1.5){
          float sunPath=pow(max(dot(R,uSunDir),0.),22.);
          skyRefl+=uSunColor*sunPath*(.32+.45*r0)*(1.-.8*uStorm);
        }

        // Diffuse sun bounce
        float NdotL = max(dot(N, uSunDir), 0.0);
        vec3 color = mix(waterBody * (0.65 + 0.45 * NdotL), skyRefl, clamp(fresnel * 0.92, 0.0, 0.92));

        // Crisp multi-lobe solar specular sparkle across wave facets
        vec3 H = normalize(uSunDir + V);
        float NdotH = max(dot(N, H), 0.0);
        float specTight = pow(NdotH, 320.0) * 3.2;
        float specBroad = pow(NdotH, 36.0) * 0.32;
        float sunVis = 1.0 - uStorm * 0.72;
        color += uSunColor * (specTight + specBroad) * sunVis;

        // Organic lace whitecap foam on steep wave crests & ship hull contact rings (reuses r0 + n1)
        float foamNoise = mix(n1, r0, 0.55);
        if(uDetail>1.5 && detailFade>0.01){
          float lace=fbm3(uv2*2.4+vec2(n1,r0));
          foamNoise += (lace-.5)*detailFade*.65;
          float glitter=smoothstep(.53,.82,lace)*pow(NdotH,95.);
          color += uSunColor * glitter * detailFade * sunVis * (uDetail>2.5?.68:.32);
          color += vec3(.01,.12,.13)*smoothstep(.55,1.,vCrest)*NdotL*(1.-uNight)*detailFade;
        }
        float crestFoam = smoothstep(0.68 - uStorm * 0.24, 0.95 - uStorm * 0.18, vCrest + (foamNoise - 0.45) * 0.45);

        float hullRing=wake((inverseA*vec4(vWorldPos,1.)).xyz,uSpeed.x,foamNoise)
                      +wake((inverseB*vec4(vWorldPos,1.)).xyz,uSpeed.y,foamNoise);
        float foam = clamp(crestFoam * (0.35 + uStorm * 0.65) + hullRing, 0.0, 0.88);
        vec3 foamColor = mix(vec3(0.92, 0.96, 0.98), vec3(0.66, 0.73, 0.77), uStorm);
        color = mix(color, foamColor, foam * (0.55 + 0.45 * detailFade));

        // Exponential horizon fog matching scene.fog seamlessly
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        color*=1.-.74*uNight;
        color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.frustumCulled = false;

  // Atmospheric Sky Dome with Sun Disc, Golden Mie Scattering Halo, and Drifting Layered Clouds!
  const skyGeo = new THREE.SphereGeometry(1650, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uNight: {value:0},
      uTime: { value: 0 },
      uStorm: { value: 0.14 },
      uSunDir: { value: sunDirection.clone() },
      uSunColor: { value: _sunClear.clone() },
      uTopColor: { value: _skyClearTop.clone() },
      uMidColor: { value: _skyClearMid.clone() },
      uHorizonColor: { value: _skyClearHorizon.clone() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uNight;
      uniform float uTime;
      uniform float uStorm;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;

      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = rot * p * 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        // 3-stop Rayleigh sky gradient
        vec3 sky = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
        sky = mix(sky, uTopColor, smoothstep(0.22, 0.88, h));

        // Solar Mie glow + sun disc (softened behind storm clouds)
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float sunVis = 1.0 - uStorm * 0.82;
        sky += uSunColor * pow(sunDot, 10.0) * 0.34 * sunVis;
        sky += uSunColor * pow(sunDot, 120.0) * 0.95 * sunVis;
        sky += vec3(1.0, 0.97, 0.9) * smoothstep(0.9985, 0.9996, sunDot) * 2.4 * sunVis;

        // Procedural drifting cumulus / maritime storm clouds projected onto upper sky plane
        if (d.y > 0.02) {
          vec2 cloudUv = (d.xz / (d.y + 0.16)) * 0.72 + vec2(uTime * 0.014, uTime * 0.008);
          float c1 = fbm(cloudUv);
          float c2 = fbm(cloudUv * 2.1 - vec2(uTime * 0.01, 0.0));
          float cloudDensity = c1 * 0.68 + c2 * 0.32;

          float coverage = mix(0.52, 0.28, uStorm);
          float mask = smoothstep(coverage, coverage + 0.32, cloudDensity);
          // Fade clouds smoothly near the sea horizon for crisp atmospheric haze
          mask *= smoothstep(0.02, 0.18, d.y);

          // Sunlit warm cloud tops vs slate-blue shadowed cloud undersides (linear RGB)
          vec3 cloudBright = mix(vec3(0.96, 0.91, 0.84), vec3(0.28, 0.34, 0.40), uStorm);
          vec3 cloudDark = mix(vec3(0.32, 0.42, 0.54), vec3(0.08, 0.11, 0.15), uStorm);
          float sunEdge = pow(sunDot, 3.0) * 0.42 * sunVis;
          vec3 cloudCol = mix(cloudDark, cloudBright, clamp(c2 + sunEdge, 0.0, 1.0));

          sky = mix(sky, cloudCol, mask * mix(0.78, 0.94, uStorm));
        }

        // Distant volcanic archipelago, two haze layers in the sky dome.
        if(d.y>-.025 && d.y<.18) {
          vec2 q=vec2(d.x,d.z);
          float ridge=fbm(q*9.)*.082+fbm(q*42.)*.019;
          float island=smoothstep(.38,.69,fbm(q*2.7+5.1));
          float farEdge=(ridge+.04)*island;
          float nearEdge=ridge*smoothstep(.35,.7,fbm(q*4.1-3.));
          sky=mix(sky,vec3(.20,.32,.39),.72*(1.-smoothstep(farEdge,farEdge+.0015,max(h,.002))));
          sky=mix(sky,vec3(.055,.133,.16),.86*(1.-smoothstep(nearEdge,nearEdge+.0015,max(h,.002))));
        }
        // Horizon mist band
        float mist = exp(-abs(d.y) * 14.0);
        sky = mix(sky, uHorizonColor, mist * (0.45 + uStorm * 0.45));

        sky*=1.-uNight*.7;
        if(uNight>.1 && d.y>.06){
          vec2 id=floor(d.xz/(d.y+.4)*260.);
          float star=fract(sin(dot(id,vec2(321.,78.22)))*23116.);
          sky+=smoothstep(.9993,1.,star)*uNight*(1.-uStorm)*smoothstep(.06,.4,h);
        }
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;

  const cell = size / segments;

  return {
    oceanMesh,
    skyMesh,
    sunDirection,
    update(cameraPos, simTime, stormIntensity, scene, sunLight, hemiLight, shipAPos, shipBPos, hullA, hullB) {
      oceanMat.uniforms.cut.value=hullA.userData.cutaway?1:hullB.userData.cutaway?2:0;
      oceanMat.uniforms.uSpeed.value.set(hullA.userData.knots||0,hullB.userData.knots||0);
      hullA.updateMatrix();
      hullB.updateMatrix();
      oceanMat.uniforms.inverseA.value.copy(hullA.matrix).invert();
      oceanMat.uniforms.inverseB.value.copy(hullB.matrix).invert();
      // Snap ocean grid to cell-size increments so vertices never swim when camera moves
      const snapX = Math.round(cameraPos.x / cell) * cell;
      const snapZ = Math.round(cameraPos.z / cell) * cell;
      oceanMesh.position.set(snapX, 0, snapZ);
      skyMesh.position.copy(cameraPos);

      _tmpTop.copy(_skyClearTop).lerp(_skyStormTop, stormIntensity);
      _tmpMid.copy(_skyClearMid).lerp(_skyStormMid, stormIntensity);
      _tmpHorizon.copy(_skyClearHorizon).lerp(_skyStormHorizon, stormIntensity);
      _tmpFog.copy(_fogClear).lerp(_fogStorm, stormIntensity);
      _tmpSun.copy(_sunClear).lerp(_sunStorm, stormIntensity);

      // Time comes from the authoritative simulation, including late joiners.
      const phaseAngle=simTime*Math.PI/300+.9;
      const altitude=Math.cos(phaseAngle);
      const night=1-THREE.MathUtils.smoothstep(altitude,-.28,.04);
      const amber=(1-THREE.MathUtils.smoothstep(Math.abs(altitude),0,.5))*(1-stormIntensity);
      _tmpSun.lerp(sunset,amber*.9).lerp(moon,night);
      _tmpHorizon.lerp(dusk,amber*.75).multiplyScalar(1-night*.78);
      _tmpMid.multiplyScalar(1-night*.77);
      _tmpTop.multiplyScalar(1-night*.83);
      _tmpFog.lerp(_tmpHorizon,.65).multiplyScalar(1-night*.76);
      sunDirection.set(Math.sin(phaseAngle),Math.abs(altitude)*.72+.06,.67).normalize();
      sunLight.position.copy(sunLight.target.position).addScaledVector(sunDirection,101);
      for(const mat of [skyMat,oceanMat]){
        mat.uniforms.uNight.value=night;
        mat.uniforms.uSunDir.value.copy(sunDirection);
      }
      scene.environmentIntensity=.68-.42*night;
      // A high spectator camera looks through less dense sea mist.
      const overhead=THREE.MathUtils.smoothstep(cameraPos.y,18,100);
      const fogDensity = (0.0018 + stormIntensity * 0.0068)*(1-.57*overhead);

      oceanMat.uniforms.uTime.value = simTime;
      oceanMat.uniforms.uStorm.value = stormIntensity;
      oceanMat.uniforms.uSunColor.value.copy(_tmpSun);
      oceanMat.uniforms.uSkyTop.value.copy(_tmpTop);
      oceanMat.uniforms.uSkyHorizon.value.copy(_tmpHorizon);
      oceanMat.uniforms.uFogColor.value.copy(_tmpFog);
      oceanMat.uniforms.uFogDensity.value = fogDensity;
      oceanMat.uniforms.uShipA.value.set(shipAPos.x, shipAPos.z);
      oceanMat.uniforms.uShipB.value.set(shipBPos.x, shipBPos.z);

      skyMat.uniforms.uTime.value = simTime;
      skyMat.uniforms.uStorm.value = stormIntensity;
      skyMat.uniforms.uSunColor.value.copy(_tmpSun);
      skyMat.uniforms.uTopColor.value.copy(_tmpTop);
      skyMat.uniforms.uMidColor.value.copy(_tmpMid);
      skyMat.uniforms.uHorizonColor.value.copy(_tmpHorizon);

      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.copy(_tmpFog);
        scene.fog.density = fogDensity;
      }
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(_tmpHorizon);
      }

      sunLight.color.copy(_tmpSun);
      const phase=simTime%13.7;
      const sheet=stormIntensity>.75 ? 1.65*Math.exp(-Math.pow((phase-3.5)/.19,2)) : 0;
      sunLight.intensity = (2.38 - stormIntensity * 1.5)*(1-.72*night)+sheet;
      skyMat.uniforms.uMidColor.value.multiplyScalar(1+sheet);
      hemiLight.color.copy(_tmpMid);
      hemiLight.groundColor.setHex(0x1f3642);
      hemiLight.intensity = 0.92 - stormIntensity * 0.25;
    },
    dispose() {
      oceanGeo.dispose();
      oceanMat.dispose();
      skyGeo.dispose();
      skyMat.dispose();
    },
  };
}
