// Shared by the test pages: a WebGL2 canvas and a program that draws one small quad.
function createContext(width = 320, height = 240) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  document.body.append(canvas);
  return canvas.getContext('webgl2', { antialias: false });
}

const VERTEX = `#version 300 es
uniform vec4 u_rect;
void main() {
  vec2 corner = vec2(gl_VertexID % 3 == 1 || gl_VertexID >= 4 ? 1 : 0, gl_VertexID % 3 == 2 || gl_VertexID == 3 ? 1 : 0);
  if (gl_VertexID == 4) corner = vec2(1, 1);
  if (gl_VertexID == 5) corner = vec2(0, 1);
  if (gl_VertexID == 3) corner = vec2(1, 0);
  gl_Position = vec4(u_rect.xy + corner * u_rect.zw, 0, 1);
}`;

function createProgram(gl, color = 'vec4(1.0, 0.5, 0.0, 1.0)') {
  const program = gl.createProgram();
  const fragment = `#version 300 es\nprecision mediump float;\nout vec4 o;\nvoid main() { o = ${color}; }`;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  return { program, rect: gl.getUniformLocation(program, 'u_rect') };
}

// Two triangles.
function drawQuad(gl, { program, rect }, x, y, w, h) {
  gl.useProgram(program);
  gl.uniform4f(rect, x, y, w, h);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

const query = (name, fallback) => Number(new URLSearchParams(location.search).get(name) ?? fallback);
