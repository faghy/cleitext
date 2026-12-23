/**
 * WebGL2 renderer for Spazho environments: opaque meshes with vertex colours,
 * one texture, simple light for lit materials, distance fog, and colour/picture
 * overrides for the slots of a space. Draws only when asked (no loop running
 * while nothing moves, to save phone batteries).
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */
import type { Vec3 } from '../../format/space.ts';
import type { Model } from './gltf.ts';
import { multiply, perspective, view, type Mat4 } from './math.ts';

const VS = `#version 300 es
layout(location=0) in vec3 a_pos;
layout(location=1) in vec4 a_color;
layout(location=2) in vec2 a_uv;
layout(location=3) in vec3 a_normal;
uniform mat4 u_vp, u_model;
out vec4 v_color; out vec2 v_uv; out vec3 v_normal; out vec3 v_world;
void main() {
  vec4 w = u_model * vec4(a_pos, 1.0);
  v_world = w.xyz; v_color = a_color; v_uv = a_uv;
  v_normal = mat3(u_model) * a_normal;
  gl_Position = u_vp * w;
}`;

const FS = `#version 300 es
precision highp float;
in vec4 v_color; in vec2 v_uv; in vec3 v_normal; in vec3 v_world;
uniform vec4 u_base; uniform vec3 u_emissive; uniform sampler2D u_tex;
uniform bool u_hasTex, u_unlit; uniform vec3 u_eye, u_fog; uniform float u_fogDensity;
out vec4 o;
void main() {
  vec4 c = u_base * v_color;
  if (u_hasTex) c *= texture(u_tex, v_uv);
  vec3 rgb = c.rgb;
  if (!u_unlit) {
    vec3 n = normalize(v_normal);
    float light = 0.45 + 0.55 * max(dot(n, normalize(vec3(0.3, 1.0, 0.4))), 0.0);
    rgb *= light;
  }
  rgb += u_emissive;
  float f = 1.0 - exp(-length(v_world - u_eye) * u_fogDensity);
  rgb = mix(rgb, u_fog, f);
  o = vec4(pow(max(rgb, 0.0), vec3(1.0 / 2.2)), 1.0);
}`;

interface Draw {
  vao: WebGLVertexArrayObject;
  count: number;
  indexType: number | null;
  model: Mat4;
  material: number;
  node: string;
}

export interface NodeBounds {
  min: Vec3;
  max: Vec3;
  /** The way the node's first triangle faces (a flat surface: its front). */
  normal: Vec3;
  /** Its first quad: a corner, and the sides along its width and its height. */
  origin?: Vec3;
  right?: Vec3;
  up?: Vec3;
  first?: boolean;
  axes?: { at: Vec3; r: Vec3; u: Vec3; r0: number; r1: number; u0: number; u1: number };
}

export interface Camera {
  position: Vec3;
  yaw: number;
  pitch: number;
  fov: number;
}

/** sRGB hex → linear rgb. */
export function linearColor(hex: string): Vec3 {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.pow(v / 255, 2.2)) as Vec3;
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private draws: Draw[] = [];
  private textures: (WebGLTexture | null)[] = [];
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private materials: Model['materials'] = [];
  /** Slot overrides by glTF node name. */
  private nodeColor = new Map<string, [number, number, number, number]>();
  private nodeTexture = new Map<string, WebGLTexture>();
  /** Where each node is (0.4.0): its box and the way its first face looks, in world space. */
  private bounds = new Map<string, NodeBounds>();
  background: Vec3 = [0, 0, 0];
  fogDensity = 0.055;
  viewProjection: Mat4 = new Float32Array(16);

  static create(canvas: HTMLCanvasElement): Renderer | null {
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      powerPreference: 'default',
    });
    return gl ? new Renderer(gl) : null;
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p) ?? 'program');
    this.program = p;
    for (const name of [
      'u_vp',
      'u_model',
      'u_base',
      'u_emissive',
      'u_tex',
      'u_hasTex',
      'u_unlit',
      'u_eye',
      'u_fog',
      'u_fogDensity',
    ])
      this.uniforms[name] = gl.getUniformLocation(p, name);
  }

  async load(model: Model): Promise<void> {
    const gl = this.gl;
    this.materials = model.materials;
    this.textures = await Promise.all(
      model.images.map(async (img) => {
        try {
          // glTF puts the texture origin at the top left, as WebGL reads the rows: no flip.
          const bitmap = await createImageBitmap(
            new Blob([img.bytes as BlobPart], { type: img.mime }),
          );
          return this.texture(bitmap, true);
        } catch {
          return null;
        }
      }),
    );
    for (const p of model.primitives) {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const attrib = (loc: number, data: Float32Array | null, size: number, fallback: number[]) => {
        if (!data) {
          gl.disableVertexAttribArray(loc);
          if (size === 4)
            gl.vertexAttrib4f(loc, fallback[0]!, fallback[1]!, fallback[2]!, fallback[3]!);
          else if (size === 3) gl.vertexAttrib3f(loc, fallback[0]!, fallback[1]!, fallback[2]!);
          else gl.vertexAttrib2f(loc, fallback[0]!, fallback[1]!);
          return;
        }
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      };
      attrib(0, p.positions, 3, []);
      attrib(1, p.colors, 4, [1, 1, 1, 1]);
      attrib(2, p.uvs, 2, [0, 0]);
      attrib(3, p.normals, 3, [0, 1, 0]);
      let indexType: number | null = null;
      if (p.indices) {
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.indices, gl.STATIC_DRAW);
        indexType = p.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      }
      gl.bindVertexArray(null);
      this.measure(p);
      this.draws.push({
        vao,
        count: p.indices ? p.indices.length : p.positions.length / 3,
        indexType,
        model: p.matrix,
        material: p.material,
        node: p.node,
      });
    }
  }

  private measure(p: Model['primitives'][number]) {
    const m = p.matrix;
    const at = (i: number): Vec3 => {
      const [x, y, z] = [p.positions[i * 3]!, p.positions[i * 3 + 1]!, p.positions[i * 3 + 2]!];
      return [
        m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
        m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
        m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
      ];
    };
    const b = this.bounds.get(p.node) ?? {
      min: [Infinity, Infinity, Infinity] as Vec3,
      max: [-Infinity, -Infinity, -Infinity] as Vec3,
      normal: [0, 0, 1] as Vec3,
      first: true,
    };
    const n = p.positions.length / 3;
    for (let i = 0; i < n; i++) {
      const v = at(i);
      for (let k = 0; k < 3; k++) {
        b.min[k] = Math.min(b.min[k]!, v[k]!);
        b.max[k] = Math.max(b.max[k]!, v[k]!);
      }
    }
    if (b.first && n >= 3) {
      // A surface's first triangle (bottom-left, bottom-right, top-right): its axes and front.
      const i0 = p.indices ? p.indices[0]! : 0;
      const i1 = p.indices ? p.indices[1]! : 1;
      const i2 = p.indices ? p.indices[2]! : 2;
      const [a, c, d] = [at(i0), at(i1), at(i2)];
      const unit = (v: Vec3): Vec3 => {
        const l = Math.hypot(...v) || 1;
        return [v[0] / l, v[1] / l, v[2] / l];
      };
      const r = unit([c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
      const u = unit([d[0] - c[0], d[1] - c[1], d[2] - c[2]]);
      b.normal = unit([
        r[1] * u[2] - r[2] * u[1],
        r[2] * u[0] - r[0] * u[2],
        r[0] * u[1] - r[1] * u[0],
      ]);
      b.axes = { at: a, r, u, r0: Infinity, r1: -Infinity, u0: Infinity, u1: -Infinity };
      b.first = false;
    }
    // The surface's extent along its own axes, over all its vertices (it may be split in cells).
    const ax = b.axes;
    if (ax) {
      for (let i = 0; i < n; i++) {
        const v = at(i);
        const d: Vec3 = [v[0] - ax.at[0], v[1] - ax.at[1], v[2] - ax.at[2]];
        const pr = d[0] * ax.r[0] + d[1] * ax.r[1] + d[2] * ax.r[2];
        const pu = d[0] * ax.u[0] + d[1] * ax.u[1] + d[2] * ax.u[2];
        ax.r0 = Math.min(ax.r0, pr);
        ax.r1 = Math.max(ax.r1, pr);
        ax.u0 = Math.min(ax.u0, pu);
        ax.u1 = Math.max(ax.u1, pu);
      }
      b.origin = [0, 1, 2].map((k) => ax.at[k]! + ax.r[k]! * ax.r0 + ax.u[k]! * ax.u0) as Vec3;
      b.right = ax.r.map((x) => x * (ax.r1 - ax.r0)) as Vec3;
      b.up = ax.u.map((x) => x * (ax.u1 - ax.u0)) as Vec3;
    }
    this.bounds.set(p.node, b);
  }

  /** A node's box and facing (0.4.0), or undefined. */
  nodeBounds(node: string): NodeBounds | undefined {
    return this.bounds.get(node);
  }

  /** A texture from a picture, a canvas or a bitmap; sRGB, mipmapped. */
  texture(source: TexImageSource, repeat = false): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    return t;
  }

  /** Slot overrides: a picture or a colour on every primitive of a node. */
  setNodeTexture(node: string, source: TexImageSource) {
    this.nodeTexture.set(node, this.texture(source));
  }

  /** The node's current picture, to put back after a video (0.2.0). */
  nodeTextureOf(node: string): WebGLTexture | undefined {
    return this.nodeTexture.get(node);
  }

  restoreNodeTexture(node: string, texture: WebGLTexture | undefined) {
    if (texture) this.nodeTexture.set(node, texture);
    else this.nodeTexture.delete(node);
  }

  /**
   * A video on a node (0.2.0): one texture, without mipmaps, refreshed with
   * the frame on screen by `updateVideo` before each draw while it plays.
   */
  setNodeVideo(node: string): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.SRGB8_ALPHA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 255]),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.nodeTexture.set(node, t);
    return t;
  }

  updateVideo(texture: WebGLTexture, video: HTMLVideoElement) {
    if (video.readyState < 2) return; // no frame yet
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
  }

  setNodeColor(node: string, hex: string) {
    this.nodeColor.set(node, [...linearColor(hex), 1]);
  }

  hasNode(node: string): boolean {
    return this.draws.some((d) => d.node === node);
  }

  render(camera: Camera, width: number, height: number, pixelRatio: number) {
    const gl = this.gl;
    const canvas = gl.canvas as HTMLCanvasElement;
    const w = Math.max(1, Math.round(width * pixelRatio));
    const h = Math.max(1, Math.round(height * pixelRatio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.clearColor(...(this.background.map((v) => Math.pow(v, 1 / 2.2)) as Vec3), 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.viewProjection = multiply(
      perspective(camera.fov, width / height, 0.05, 200),
      view(camera.position, camera.yaw, camera.pitch),
    );

    const u = this.uniforms;
    gl.useProgram(this.program);
    gl.uniformMatrix4fv(u.u_vp!, false, this.viewProjection);
    gl.uniform3fv(u.u_eye!, camera.position);
    gl.uniform3fv(u.u_fog!, this.background);
    gl.uniform1f(u.u_fogDensity!, this.fogDensity);
    gl.uniform1i(u.u_tex!, 0);
    gl.activeTexture(gl.TEXTURE0);
    for (const d of this.draws) {
      const m = this.materials[d.material]!;
      const tex =
        this.nodeTexture.get(d.node) ?? (m.texture !== null ? this.textures[m.texture] : null);
      const color = this.nodeTexture.has(d.node)
        ? [1, 1, 1, 1]
        : (this.nodeColor.get(d.node) ?? m.color);
      gl.uniformMatrix4fv(u.u_model!, false, d.model);
      gl.uniform4fv(u.u_base!, color);
      gl.uniform3fv(u.u_emissive!, m.emissive);
      gl.uniform1i(u.u_unlit!, m.unlit ? 1 : 0);
      gl.uniform1i(u.u_hasTex!, tex ? 1 : 0);
      if (tex) gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.bindVertexArray(d.vao);
      if (d.indexType !== null) gl.drawElements(gl.TRIANGLES, d.count, d.indexType, 0);
      else gl.drawArrays(gl.TRIANGLES, 0, d.count);
    }
    gl.bindVertexArray(null);
  }
}
