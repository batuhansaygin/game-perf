const VERTEX = `#version 300 es
uniform vec4 u_rect;
void main() {
  vec2 corners[6] = vec2[6](vec2(0, 0), vec2(1, 0), vec2(0, 1), vec2(1, 0), vec2(1, 1), vec2(0, 1));
  gl_Position = vec4(u_rect.xy + corners[gl_VertexID] * u_rect.zw, 0, 1);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(1.0, 0.5, 0.0, 1.0); }`;

export function createBoard(gl, count) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const rect = gl.getUniformLocation(program, 'u_rect');

  return {
    draw() {
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (let i = 0; i < count; i++) {
        gl.useProgram(program);
        gl.uniform4f(rect, (i % 40) / 20 - 1, Math.floor(i / 40) / 20 - 1, 0.04, 0.04);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    },
  };
}
