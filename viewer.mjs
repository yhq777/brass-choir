// Brass Choir's Z-up scene, before model.py's glTF display-axis conversion.
// Repack its interleaved float vertices once, so each pass needs one mesh draw.
function readChoir(bytes) {
  const header = new DataView(bytes);
  const word = (i) => header.getUint32(i, true);
  const bin = 28 + word(12);
  if (
    word(0) !== 0x46546c67 ||
    word(4) !== 2 ||
    word(8) !== bytes.byteLength ||
    word(16) !== 0x4e4f534a ||
    word(bin - 4) !== 0x004e4942 ||
    bin + word(bin - 8) !== bytes.byteLength
  )
    throw Error("Invalid GLB");
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, word(12))));
  const nodes = doc.nodes.slice(0, 6);
  if (nodes.length !== 6 || doc.nodes[6]?.name !== "Brass Choir")
    throw Error("Expected Brass Choir");
  let nv = 0,
    ni = 0;
  const parts = [];
  // Draw the raised gears before the case, for early depth rejection.
  for (let id = 5; id >= 0; id--) {
    for (const p of doc.meshes[nodes[id].mesh].primitives) {
      const v = doc.accessors[p.attributes.POSITION],
        n = doc.accessors[p.attributes.NORMAL];
      const i = doc.accessors[p.indices];
      const vertices = doc.bufferViews[v.bufferView],
        indices = doc.bufferViews[i.bufferView];
      if (
        vertices.byteStride !== 24 ||
        v.componentType !== 5126 ||
        n.componentType !== 5126 ||
        n.bufferView !== v.bufferView ||
        n.byteOffset !== 12 ||
        v.byteOffset ||
        i.byteOffset ||
        i.componentType !== 5125 ||
        v.count * 24 !== vertices.byteLength ||
        i.count * 4 !== indices.byteLength ||
        i.count % 3 ||
        !(p.material >= 0 && p.material <= 12)
      )
        throw Error("Unexpected Brass Choir primitive");
      parts.push([
        new Float32Array(bytes, bin + vertices.byteOffset, v.count * 6),
        new Uint32Array(bytes, bin + indices.byteOffset, i.count),
        id * 16 + p.material,
      ]);
      nv += v.count;
      ni += i.count;
    }
  }
  if (nv * 24 + ni * 4 > bytes.byteLength || !ni) throw Error("Unexpected mesh size");
  const verts = new Float32Array(nv * 7),
    faces = new Uint32Array(ni);
  let dst = 0,
    first = 0;
  for (const [v, i, tag] of parts) {
    const base = dst / 7;
    for (let j = 0; j < v.length; j += 6) {
      for (let k = 0; k < 6; k++) verts[dst++] = v[j + k];
      verts[dst++] = tag;
    }
    for (let j = 0; j < i.length; j++) {
      if (i[j] >= v.length / 6) throw Error("Bad triangle index");
      faces[first++] = base + i[j];
    }
  }
  return { verts, faces, planets: nodes.slice(3).map((n) => n.translation) };
}

// All five quaternion tracks are constant-speed planar rotations. Compose
// each planet's -3 turns with the bridge's +1, including the tooth offset.
function pose(seconds, planets, transforms, lights) {
  const a = (seconds * Math.PI) / 8,
    c = Math.cos(a),
    s = Math.sin(a);
  const spin = Math.PI / 24 - 2 * a;
  transforms.set([1, 0, 0, 0, Math.cos(4 * a), Math.sin(4 * a), 0, 0, c, s, 0, 0]);
  for (let j = 0; j < 3; j++) {
    const [x, y] = planets[j];
    transforms.set([Math.cos(spin), Math.sin(spin), c * x - s * y, s * x + c * y], 12 + 4 * j);
    // A planet strikes the nearest pin on crossing it, once per second.
    const t = seconds + (j * 16) / 3,
      pin = Math.floor(t + 1e-7);
    const b = (pin * Math.PI) / 8,
      phase = Math.max(0, t - pin);
    lights.set([Math.cos(b), Math.sin(b), Math.exp(-9 * phase), Math.exp(-6 * phase)], 4 * j);
  }
}

const header = `#version 300 es
precision highp float;
precision highp int;
`;

const camera = `
uniform vec4 eye, rightAxis, upAxis, backAxis;
uniform vec4 motion[6];
uniform vec4 lamp[3];
uniform float seconds;
const float tau = 6.28318530718;
vec3 lightDir() { return normalize(vec3(-.92,-.47,1.4)); }
vec3 lightSpace(vec3 p) {
  vec3 z = lightDir(), x = normalize(cross(vec3(0,0,1),z));
  return vec3(dot(p,x)/5.5, dot(p,cross(z,x))/5.5, -dot(p,z)/6.5);
}
`;

const vertex =
  camera +
  `
layout(location=0) in vec3 coord;
layout(location=1) in vec3 normal;
layout(location=2) in float tag;
out vec3 world, localPos, norm;
flat out int material;
void main() {
  vec4 m = motion[int(tag) >> 4];
  mat2 turn = mat2(m.x,m.y,-m.y,m.x);
  world = vec3(turn * coord.xy + m.zw, coord.z);
#ifdef SHADOW
  gl_Position = vec4(lightSpace(world),1);
#else
  localPos = coord;
  norm = vec3(turn * normal.xy,normal.z);
  material = int(tag) & 15;
  vec3 d = world - eye.xyz;
  float z = -dot(d,backAxis.xyz);
  gl_Position = vec4(dot(d,rightAxis.xyz)/rightAxis.w, dot(d,upAxis.xyz)/upAxis.w,
                     1.020202*z - 1.010101,z);
#endif
}
`;

const quad = `
out vec2 screen;
void main() {
  screen = gl_VertexID == 0 ? vec2(-1,-1) : gl_VertexID == 1 ? vec2(3,-1) : vec2(-1,3);
  gl_Position = vec4(screen,.9999,1);
}
`;

const random = `
float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
  q += dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float sat(float x) { return clamp(x,0.,1.); }
`;

// Store a square-root encoded HDR colour and relative view depth in RGBA8.
// This also works on phones without float colour attachments.
const surface =
  camera +
  random +
  `
uniform highp sampler2DShadow shadowMap;
out vec4 frag;
vec4 packScene(vec3 c,float depth) {
  return vec4(sqrt(max(c,vec3(0.)))/3., .5+(depth-backAxis.w)/12.);
}
float grainNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float visibility(vec3 p,vec3 n) {
  vec3 q = lightSpace(p + n*.005)*.5+.5;
  if (any(greaterThan(abs(q.xy-.5),vec2(.499)))) return 1.;
  q.z -= .00029;
  vec2 d = vec2(.00036,-.00036);
  float v = texture(shadowMap,q+vec3(d.xx,0)) + texture(shadowMap,q+vec3(d.xy,0)) +
            texture(shadowMap,q+vec3(d.yx,0)) + texture(shadowMap,q+vec3(d.yy,0));
  return mix(v*.25,1.,smoothstep(5.80,6.37,length(p.xy)));
}
`;

const floorShader =
  surface +
  `
in vec2 screen;
void main() {
  vec3 ray = rightAxis.xyz*screen.x*rightAxis.w + upAxis.xyz*screen.y*upAxis.w - backAxis.xyz;
  float z = min(90.,(-.73-eye.z)/min(ray.z,-.0001));
  vec3 p = eye.xyz + z*ray;
  float r = length(p.xy);
  float silk = .67+.28*grainNoise(p.xy*.83)+.15*grainNoise(p.xy*6.)+.17*grainNoise(p.xy*195.);
  vec3 c = mix(vec3(.012,.024,.035),vec3(.032,.066,.079),sat(.56+.12*p.y))*silk;
  c *= smoothstep(4.7,6.6,r)*.67+.12;
  c *= .53+.47*visibility(p,vec3(0,0,1));
  c += vec3(.027,.011,.003)*exp(-abs(r-5.)*2.);
  frag = packScene(c,z);
}
`;

const brass =
  surface +
  `
in vec3 world, localPos, norm;
flat in int material;
vec3 studio(vec3 r,float rough) {
  vec3 c = mix(vec3(.10,.064,.043),vec3(.069,.116,.18),smoothstep(-.24,.52,r.z));
  c += vec3(2.,1.83,1.64)*smoothstep(.60,.985,dot(r,normalize(vec3(-.54,.52,.84))));
  c += vec3(1.5,1.8,2.6)*smoothstep(.89-rough*.3,.97,dot(r,normalize(vec3(.7,.6,.19))));
  c += vec3(1.2,.66,.35)*smoothstep(.82,.98,dot(r,normalize(vec3(.68,-.71,.42))));
  c += vec3(3.2,2.85,2.55)*smoothstep(.94-rough*.12,.975,dot(r,normalize(vec3(-.9,-.48,.39))));
  float line = abs(r.z-.23-.37*r.x);
  c += vec3(.84,.93,1.)*1.9*(1.-smoothstep(.013,.035+.44*rough,line))*smoothstep(.2,.8,r.y);
  c += vec3(.9,.55,.35)*2.*(1.-smoothstep(0.,.11+rough*.25,abs(r.x+.34)))*smoothstep(-.45,.2,r.z);
  return c + vec3(.38,.32,.23)*smoothstep(.69,.98,r.z);
}
vec3 accent(int i) {
  return i==0 ? vec3(.034,.93,.69) : i==1 ? vec3(1.,.155,.036) : vec3(.147,.44,1.);
}
vec3 glow(vec3 p) {
  vec3 c = vec3(0.);
  for(int j=0;j<3;j++) {
    vec2 axis = lamp[j].xy;
    vec2 pin = 4.35*axis-p.xy;
    vec3 gem = vec3(motion[j+3].zw,.87)-p;
    vec2 path = vec2(dot(p.xy,axis),dot(p.xy,vec2(-axis.y,axis.x)));
    float trail = smoothstep(2.55,2.82,path.x)*(1.-smoothstep(4.25,4.49,path.x));
    float shine = trail*(.48*exp(-abs(path.y)*9.)+2.2*exp(-abs(path.y)*96.));
    c += accent(j)*(lamp[j].z*(shine+.122/(.04+dot(pin,pin)))+.033/(.077+dot(gem,gem)));
  }
  return c;
}
void main() {
  vec3 p = world, n = normalize(norm), v = normalize(eye.xyz-p);
  if (dot(n,v)<0.) n = -n;
  int m = material;
  float rad = length(localPos.xy);
  vec2 xy = localPos.xy + localPos.z*vec2(.811,.371);
  float rough = .25, metal = .94;
  vec3 base = vec3(.86,.486,.167);
  if(m==1) {base=vec3(1.,.711,.309); rough=.15;}
  if(m==2 || m==12) {
    base = m==2 ? vec3(.006,.025,.041) : vec3(.024,.117,.121);
    base *= .9+.34*grainNoise(xy*10.);
    metal=.3; rough=.36;
  }
  if(m==3) {base=vec3(.44,.14,.04); rough=.30;}
  if(m==4) {base=vec3(.077,.091,.117); rough=.29;}
  if(m==5) {base=vec3(.82,.86,.93); rough=.18;}
  if(m==6) {base=vec3(.9,.81,.64); rough=.27; metal=.05;}
  if(m>=7) {rough=.12; metal=.15;}
  else {
    float grain = grainNoise(vec2(rad*400.,localPos.x*6.))-.5;
    float flake = grainNoise(xy*197.)-.5;
    rough += (grain+flake)*.095;
    base *= 1.+grain*.17+flake*.087;
    n = normalize(n+.027*(grain+.42*flake)*vec3(normalize(localPos.xy+.001),0.));
  }
  float nv = sat(dot(n,v)), fres = pow(1.-nv,4.);
  vec3 r = reflect(-v,n), l = lightDir(), env = studio(r,rough), c;
  float rl = sat(dot(r,l));
  if(m>=7 && m<10) {
    float f = sin(19.*localPos.z+grainNoise(xy*6.)*6.+localPos.y*8.)*.5+.5;
    base = accent(m-7);
    vec3 gem = base*(.14+.38*f+.19*grainNoise(xy*25.)+.61*pow(sat(dot(-n,l)),1.4));
    c = gem*(1.-.45*nv)+base*pow(1.-nv,2.)*.75;
    c += base*lamp[m-7].w*(.98+2.*fres);
    c += env*(.12+fres*.55)+vec3(6.,5.,4.)*pow(rl,120.);
  } else if(m==10) {
    float clouds = grainNoise(xy*8.)+.35*grainNoise(xy*22.)+.16*grainNoise(xy*75.);
    c = vec3(3.44,1.06,.084)*(.5+.89*clouds)+vec3(1.21,.82,.31)*pow(nv,3.);
    c += vec3(4.,1.9,.7)*pow(1.-nv,3.);
  } else if(m==11) {
    c = vec3(.67,.52,.32)*(.42+nv*.6)+env*.18;
    for(int j=0;j<3;j++) {
      vec2 d = 4.35*lamp[j].xy-p.xy;
      c += accent(j)*lamp[j].z*11.*(1.-smoothstep(.09,.12,length(d)));
    }
  } else {
    float shade = visibility(p,n);
    vec3 lit = vec3(.14,.173,.23)+vec3(1.15,.902,.627)*shade*sat(dot(n,l));
    vec3 varnish = mix(mix(vec3(.041),base,metal),vec3(.94),fres);
    if(m==0) {
      float radial = sin(rad*457.+.76*grainNoise(xy*8.));
      env *= .77+.064*radial+.14*grainNoise(xy*2.);
    }
    if(m==2) env *= .45;
    c = base*lit*(1.-metal*.8)+env*varnish*(.55+.39*shade);
    c += vec3(1.,.76,.54)*pow(rl,110.)*3.*shade;
    c += vec3(.36,.74,1.)*.4*pow(sat(dot(r,normalize(vec3(.2,.76,.7)))),26.);
    vec3 sun = vec3(0,0,.95)-p;
    float pulse = .32+.04*sin(seconds*tau*3./16.);
    c += vec3(1.,.43,.092)*pulse*max(0.,.36+dot(n,normalize(sun)))/(.26+dot(sun,sun));
  }
  c += glow(p)*(.28+fres);
  frag = packScene(c*clamp(.66+.46*p.z,.32,1.),dot(eye.xyz-p,backAxis.xyz));
}
`;

// A golden-angle disk shares samples between ambient occlusion and bloom.
const develop =
  random +
  `
in vec2 screen;
uniform sampler2D scene;
uniform vec4 lens;
out vec4 frag;
vec4 readScene(vec2 uv) {
  vec4 s = texture(scene,uv);
  return vec4(s.rgb*s.rgb*9., (s.a-.5)*12.);
}
void main() {
  vec2 uv = .5+.5*screen, px = lens.xy;
  vec4 src = readScene(uv);
  float coc = clamp(abs(src.w)/max(lens.z+src.w,.1)*lens.w,0.,13.)/(900.*max(px.x,px.y));
  vec3 sum = src.rgb, bloom = vec3(0.);
  float ao = 0., weight = 1.;
  float a = 6.2831853*hash(gl_FragCoord.xy);
  vec2 d = vec2(cos(a),sin(a));
  const int samples = 10;
  for(int j=1;j<=samples;j++) {
    d = mat2(-.737369,.675490,-.675490,-.737369)*d;
    float f = float(j)/float(samples);
    vec4 q = readScene(uv+px*d*(1.+f*.041/max(px.x,px.y)));
    float dz = src.w-q.w;
    ao += smoothstep(.045,.2,dz)*(1.-smoothstep(.3,1.1,dz));
    bloom += clamp(q.rgb-1.05,0.,4.95);
    if(coc>.42) {
      vec4 tap = readScene(uv+px*d*sqrt(f)*coc);
      float w = smoothstep(-1.,-.05,tap.w-src.w);
      sum += tap.rgb*w;
      weight += w;
    }
  }
  vec3 col = sum/weight*max(.25,1.-.83*ao/float(samples))+bloom*(.15/float(samples));
  col *= .94*(1.-.1825*dot(screen,screen));
  col = col*(2.51*col+.03)/(col*(2.43*col+.59)+.14);
  col = pow(clamp(col,0.,1.),vec3(.45454));
  frag = vec4(col+.009*(hash(gl_FragCoord.xy)-.5),1.);
}
`;

function renderer(gl, mesh) {
  const owned = [];
  let disposed = false;
  const own = (type) => {
    const obj = gl["create" + type]();
    if (!obj) throw Error("Could not allocate WebGL " + type);
    owned.push(() => gl["delete" + type](obj));
    return obj;
  };
  function dispose() {
    if (disposed) return;
    disposed = true;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    for (const release of owned.reverse()) release();
  }
  function program(vs, fs) {
    const handle = own("Program");
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ]) {
      const shader = gl.createShader(type);
      if (!shader) throw Error("Could not allocate shader");
      gl.shaderSource(shader, header + source);
      gl.compileShader(shader);
      gl.attachShader(handle, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      const errors = gl.getAttachedShaders(handle).map((s) => gl.getShaderInfoLog(s));
      throw Error(
        [gl.getProgramInfoLog(handle), ...errors].filter(Boolean).join("\n") ||
          "WebGL shader error",
      );
    }
    const locations = {};
    for (const name of [
      "motion[0]",
      "lamp[0]",
      "seconds",
      "eye",
      "rightAxis",
      "upAxis",
      "backAxis",
      "lens",
    ]) {
      locations[name.split("[")[0]] = gl.getUniformLocation(handle, name);
    }
    return { handle, ...locations };
  }
  const FB = gl.FRAMEBUFFER,
    TEX = gl.TEXTURE_2D,
    RB = gl.RENDERBUFFER;
  function target(depth) {
    const fb = own("Framebuffer"),
      texture = own("Texture");
    gl.bindFramebuffer(FB, fb);
    gl.bindTexture(TEX, texture);
    gl.texParameteri(TEX, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(TEX, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(TEX, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(TEX, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (depth) {
      gl.texParameteri(TEX, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(TEX, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
    }
    gl.framebufferTexture2D(
      FB,
      depth ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0,
      TEX,
      texture,
      0,
    );
    return { fb, texture };
  }
  function checkTarget() {
    if (gl.checkFramebufferStatus(FB) !== gl.FRAMEBUFFER_COMPLETE)
      throw Error("Incomplete WebGL framebuffer");
  }

  try {
    const light = program("#define SHADOW\n" + vertex, "void main() {}");
    const object = program(vertex, brass);
    const floor = program(quad, floorShader);
    const post = program(quad, develop);
    const vao = own("VertexArray");
    const count = mesh.faces.length,
      planets = mesh.planets;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, own("Buffer"));
    gl.bufferData(gl.ARRAY_BUFFER, mesh.verts, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, own("Buffer"));
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.faces, gl.STATIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, i === 2 ? 1 : 3, gl.FLOAT, false, 28, i * 12);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    const shadow = target(true);
    const size = 1536;
    gl.texStorage2D(TEX, 1, gl.DEPTH_COMPONENT24, size, size);
    checkTarget();
    const colour = target(false);
    const depth = own("Renderbuffer");
    gl.bindRenderbuffer(RB, depth);
    gl.framebufferRenderbuffer(FB, gl.DEPTH_ATTACHMENT, RB, depth);
    gl.bindFramebuffer(FB, null);
    gl.bindTexture(TEX, null);
    gl.disable(gl.DITHER);
    const transforms = new Float32Array(24),
      lights = new Float32Array(12);
    const limit = Math.min(
      gl.getParameter(gl.MAX_TEXTURE_SIZE),
      gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    );
    let width = 0,
      height = 0,
      previousTime = -1;

    function draw(seconds, azimuth, elevation, zoom) {
      if (disposed || gl.isContextLost()) return;
      const w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight;
      if (!w || !h) return;
      const t = Math.max(0, Math.min(seconds, 16)) % 16;
      const z = Math.max(1, Math.min(zoom, 2.4));
      const ca = Math.cos(azimuth),
        sa = Math.sin(azimuth);
      const ce = Math.cos(elevation),
        se = Math.sin(elevation);
      const dist = 18.3 / z,
        scale = 0.318 / Math.min(w, h);
      function cameraUniforms(p) {
        gl.useProgram(p.handle);
        gl.uniform4f(p.eye, ca * ce * dist, sa * ce * dist, se * dist + 0.48, 0);
        gl.uniform4f(p.rightAxis, -sa, ca, 0, scale * w);
        gl.uniform4f(p.upAxis, -ca * se, -sa * se, ce, scale * h);
        gl.uniform4f(p.backAxis, ca * ce, sa * ce, se, dist);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.bindVertexArray(vao);
      if (previousTime !== t) {
        pose(t, planets, transforms, lights);
        previousTime = t;
        gl.bindFramebuffer(FB, shadow.fb);
        gl.viewport(0, 0, size, size);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.useProgram(light.handle);
        gl.uniform4fv(light.motion, transforms);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
      }

      // Supersample the narrow engravings on small canvases, cap fill cost on HiDPI.
      const ratio = Math.min(2, Math.sqrt(1500000 / (w * h)), limit / Math.max(w, h));
      const rw = Math.max(1, Math.round(w * ratio)),
        rh = Math.max(1, Math.round(h * ratio));
      gl.bindFramebuffer(FB, colour.fb);
      if (rw !== width || rh !== height) {
        gl.bindTexture(TEX, colour.texture);
        gl.texImage2D(TEX, 0, gl.RGBA8, rw, rh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindRenderbuffer(RB, depth);
        gl.renderbufferStorage(RB, gl.DEPTH_COMPONENT24, rw, rh);
        checkTarget();
        width = rw;
        height = rh;
      }
      gl.viewport(0, 0, rw, rh);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.bindTexture(TEX, shadow.texture);
      cameraUniforms(object);
      gl.uniform4fv(object.motion, transforms);
      gl.uniform4fv(object.lamp, lights);
      gl.uniform1f(object.seconds, t);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
      gl.disable(gl.CULL_FACE);
      cameraUniforms(floor);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.invalidateFramebuffer(FB, [gl.DEPTH_ATTACHMENT]);
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(FB, null);
      gl.viewport(0, 0, w, h);
      gl.bindTexture(TEX, colour.texture);
      gl.useProgram(post.handle);
      gl.uniform4f(post.lens, 1 / w, 1 / h, dist, 11 + (z - 1) * 5);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    return { draw, dispose };
  } catch (err) {
    dispose();
    throw err;
  }
}

export async function createViewer(canvas, url) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) throw Error("WebGL 2 is unavailable");
  const response = await fetch(url);
  if (!response.ok) throw Error("Could not load Brass Choir (" + response.status + ")");
  return renderer(gl, readChoir(await response.arrayBuffer()));
}
