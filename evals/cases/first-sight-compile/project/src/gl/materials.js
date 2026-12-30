const VERTEX = `#version 300 es
uniform vec4 u_rect;
void main() {
  vec2 corners[6] = vec2[6](vec2(0, 0), vec2(1, 0), vec2(0, 1), vec2(1, 0), vec2(1, 1), vec2(0, 1));
  gl_Position = vec4(u_rect.xy + corners[gl_VertexID] * u_rect.zw, 0, 1);
}`;

const fragment = (colour) => `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(${colour.join(', ')}, 1.0); }`;

export function createMaterials(gl) {
  const cache = new Map();

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  }

  function build(colour) {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment(colour)));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    return { program, rect: gl.getUniformLocation(program, 'u_rect') };
  }

  return {
    get(key, colour) {
      let material = cache.get(key);
      if (!material) {
        material = build(colour);
        cache.set(key, material);
      }
      return material;
    },
  };
}
