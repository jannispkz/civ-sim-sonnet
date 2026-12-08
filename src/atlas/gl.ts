/** Small helpers over WebGL2. */

export type GL = WebGL2RenderingContext;

export function program(gl: GL, vertex: string, fragment: string): WebGLProgram {
  const build = (type: number, source: string): WebGLShader => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? '';
      const line = Number(/ERROR: \d+:(\d+)/.exec(log)?.[1] ?? 0);
      throw new Error(`shader: ${log}\n${source.split('\n')[line - 1] ?? ''}`);
    }
    return shader;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, build(gl.VERTEX_SHADER, vertex));
  gl.attachShader(p, build(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`program: ${gl.getProgramInfoLog(p)}`);
  return p;
}

/** Looks uniforms up once and remembers where they are. */
export class Shader {
  readonly program: WebGLProgram;
  private readonly places = new Map<string, WebGLUniformLocation | null>();

  constructor(
    private readonly gl: GL,
    vertex: string,
    fragment: string,
  ) {
    this.program = program(gl, vertex, fragment);
  }

  use(): this {
    this.gl.useProgram(this.program);
    return this;
  }

  at(name: string): WebGLUniformLocation | null {
    let place = this.places.get(name);
    if (place === undefined) {
      place = this.gl.getUniformLocation(this.program, name);
      this.places.set(name, place);
    }
    return place;
  }

  f(name: string, ...v: number[]): this {
    const gl = this.gl;
    const at = this.at(name);
    if (v.length === 1) gl.uniform1f(at, v[0]);
    else if (v.length === 2) gl.uniform2f(at, v[0], v[1]);
    else if (v.length === 3) gl.uniform3f(at, v[0], v[1], v[2]);
    else gl.uniform4f(at, v[0], v[1], v[2], v[3]);
    return this;
  }

  i(name: string, v: number): this {
    this.gl.uniform1i(this.at(name), v);
    return this;
  }

  fv(name: string, size: 1 | 3 | 4, values: ArrayLike<number>): this {
    const gl = this.gl;
    const at = this.at(name);
    const data = values instanceof Float32Array ? values : Float32Array.from(values);
    if (size === 1) gl.uniform1fv(at, data);
    else if (size === 3) gl.uniform3fv(at, data);
    else gl.uniform4fv(at, data);
    return this;
  }

  attribute(name: string): number {
    return this.gl.getAttribLocation(this.program, name);
  }
}

export interface TextureOptions {
  width: number;
  height: number;
  internal: number;
  format: number;
  type: number;
  filter?: number;
  /** Wrap east to west. */
  repeatX?: boolean;
  repeatY?: boolean;
  mipmaps?: boolean;
}

export class Texture {
  readonly texture: WebGLTexture;

  constructor(
    private readonly gl: GL,
    readonly options: TextureOptions,
    data: ArrayBufferView | null = null,
  ) {
    this.texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    const filter = options.filter ?? gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, options.mipmaps ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, options.repeatX ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, options.repeatY ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, options.internal, options.width, options.height, 0, options.format, options.type, data);
    if (options.mipmaps && data) gl.generateMipmap(gl.TEXTURE_2D);
  }

  set(data: ArrayBufferView): void {
    const gl = this.gl;
    const o = this.options;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, o.width, o.height, o.format, o.type, data);
    if (o.mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
  }

  bind(unit: number): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
  }
}

/**
 * A buffer of quads, each described by one record of floats that all four corners share. The
 * record is written out four times and drawn with indices. Instanced drawing would save the copies,
 * but software WebGL pays for every instance separately and falls to a few frames a second.
 */
export class QuadBuffer {
  readonly buffer: WebGLBuffer;
  private readonly indices: WebGLBuffer;
  count = 0;
  private capacity = 0;
  private indexed = 0;
  private scratch = new Float32Array(0);

  constructor(
    private readonly gl: GL,
    /** Floats per quad. */
    readonly stride: number,
  ) {
    this.buffer = gl.createBuffer()!;
    this.indices = gl.createBuffer()!;
  }

  set(data: Float32Array, count = data.length / this.stride): void {
    const gl = this.gl;
    const stride = this.stride;
    const length = count * stride * 4;
    if (this.scratch.length < length) this.scratch = new Float32Array(Math.max(length, this.scratch.length * 2));
    const out = this.scratch;
    for (let q = 0, o = 0; q < count; q++) {
      const record = data.subarray(q * stride, (q + 1) * stride);
      for (let corner = 0; corner < 4; corner++, o += stride) out.set(record, o);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (length > this.capacity) {
      this.capacity = Math.max(length, this.capacity * 2);
      gl.bufferData(gl.ARRAY_BUFFER, this.capacity * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, out.subarray(0, length));
    if (count > this.indexed) {
      this.indexed = Math.max(count, this.indexed * 2);
      const index = new Uint32Array(this.indexed * 6);
      for (let q = 0; q < this.indexed; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4 + 2, q * 4 + 1, q * 4 + 3], q * 6);
      // A vertex array remembers the buffer object, so growing it here reaches every layout.
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    }
    this.count = count;
  }

  /** Describes the layout: each entry is an attribute location and its number of floats. */
  layout(attributes: [number, number][]): WebGLVertexArrayObject {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
    let offset = 0;
    for (const [location, size] of attributes) {
      if (location >= 0) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, this.stride * 4, offset * 4);
      }
      offset += size;
    }
    gl.bindVertexArray(null);
    return vao;
  }

  /** Draws a run of quads. The vertex array from `layout` must be bound. */
  draw(first = 0, count = this.count - first): void {
    if (count > 0) this.gl.drawElements(this.gl.TRIANGLES, count * 6, this.gl.UNSIGNED_INT, first * 24);
  }
}
