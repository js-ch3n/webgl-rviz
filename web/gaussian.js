'use strict';

const gaussianVertexShader = `
uniform highp sampler2D splatData;
uniform int textureWidth;
uniform int texelsPerSplat;
uniform vec2 viewport;
uniform mat3 viewToModel;
in float splatIndex;
out vec2 gaussianUV;
flat out vec4 gaussianColor;

vec4 record(int offset) {
  return texelFetch(splatData, ivec2(offset % textureWidth, offset / textureWidth), 0);
}

vec3 appearance(int base, vec3 d) {
  float x = d.x, y = d.y, z = d.z;
  vec3 color = vec3(0.5) + 0.2820947918 * record(base).rgb;
  #if SH_DEGREE >= 1
    color += 0.4886025119 * (-y * record(base+1).rgb + z * record(base+2).rgb - x * record(base+3).rgb);
  #endif
  #if SH_DEGREE >= 2
    float xx = x*x, yy = y*y, zz = z*z;
    color += 1.092548431 * x*y * record(base+4).rgb
           - 1.092548431 * y*z * record(base+5).rgb
           + 0.3153915653 * (2.0*zz-xx-yy) * record(base+6).rgb
           - 1.092548431 * x*z * record(base+7).rgb
           + 0.5462742153 * (xx-yy) * record(base+8).rgb;
  #endif
  #if SH_DEGREE >= 3
    color += -0.5900435899 * y*(3.0*xx-yy) * record(base+9).rgb
           + 2.890611443 * x*y*z * record(base+10).rgb
           - 0.4570457995 * y*(4.0*zz-xx-yy) * record(base+11).rgb
           + 0.3731763326 * z*(2.0*zz-3.0*xx-3.0*yy) * record(base+12).rgb
           - 0.4570457995 * x*(4.0*zz-xx-yy) * record(base+13).rgb
           + 1.445305721 * z*(xx-yy) * record(base+14).rgb
           - 0.5900435899 * x*(xx-3.0*yy) * record(base+15).rgb;
  #endif
  return clamp(color, 0.0, 1.0);
}

vec3 rotateVector(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w*v);
}

vec2 projectAxis(mat3 toView, vec3 axis, vec4 clip) {
  vec4 delta = projectionMatrix * vec4(toView * axis, 0.0);
  return (delta.xy - clip.xy / clip.w * delta.w) * viewport / (2.0 * clip.w);
}

void main() {
  int base = int(splatIndex) * texelsPerSplat;
  vec4 centerOpacity = record(base);
  vec4 center = modelViewMatrix * vec4(centerOpacity.xyz, 1.0);
  vec4 clip = projectionMatrix * center;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gaussianColor = vec4(0.0);
  gaussianUV = position.xy;
  if (centerOpacity.w < 1.0/255.0 || clip.w <= 0.0 || abs(clip.z) > clip.w) return;

  vec3 size = record(base+1).xyz;
  vec4 q = record(base+2);
  mat3 toView = mat3(modelViewMatrix);
  vec2 a = projectAxis(toView, rotateVector(q, vec3(size.x, 0.0, 0.0)), clip);
  vec2 b = projectAxis(toView, rotateVector(q, vec3(0.0, size.y, 0.0)), clip);
  vec2 c = projectAxis(toView, rotateVector(q, vec3(0.0, 0.0, size.z)), clip);
  // Screen covariance plus a subpixel low-pass filter. Factor it into two quad axes.
  vec3 u = vec3(a.x, b.x, c.x), v = vec3(a.y, b.y, c.y);
  float major = sqrt(dot(u,u) + 0.3);
  float shear = dot(u,v) / major;
  float minor = sqrt(max(0.3, dot(v,v) + 0.3 - shear*shear));
  vec2 offset = vec2(major*position.x, shear*position.x + minor*position.y);
  gl_Position = clip + vec4(offset * (2.0 * clip.w) / viewport, 0.0, 0.0);

  vec3 direction = normalize(viewToModel * (isOrthographic ? vec3(0.0,0.0,-1.0) : center.xyz));
  gaussianColor = vec4(appearance(base+3, direction), centerOpacity.w);
}`;

const gaussianFragmentShader = `
in vec2 gaussianUV;
flat in vec4 gaussianColor;
out vec4 splatColor;
void main() {
  float alpha = min(0.99, gaussianColor.a * exp(-0.5 * dot(gaussianUV, gaussianUV)));
  if (alpha < 1.0/255.0) discard;
  splatColor = vec4(gaussianColor.rgb, alpha);
}`;

class GaussianDisplay extends Display {
  reset() {
    this.updateTF();
  }
  updateTF() {
    const d = this.data;
    const ref = d['Reference Frame'] || fixed;
    const frame = ref.replace(/^\//,'');
    const missing = ref !== fixed && frame !== state.global['Fixed Frame'] && !state.transforms[frame];
    if (this.mesh) this.mesh.visible = !missing;
    this.stats.error = this.loadError || (this.mesh && missing ? 'No transform for ' + ref : '');
    const angles = xyz(d['Rotation (°)']).multiplyScalar(Math.PI/180);
    const rotation = new T.Quaternion().setFromEuler(new T.Euler(angles.x, angles.y, angles.z, 'ZYX'));
    const scale = Math.max(1e-5, Number(d.Scale) || 1);
    const local = new T.Matrix4().compose(xyz(d.Position), rotation, new V().setScalar(scale));
    applyPose(this.group, frameTransform(ref).multiply(local));
  }
  load(file) {
    if (!view.renderer.capabilities.isWebGL2) {
      this.loadError = 'Gaussian Splat requires WebGL 2.';
      this.updateTF();
      renderDisplays();
      return;
    }
    this.loading?.terminate();
    const worker = this.loading = new Worker('/gaussian-worker.js');
    this.filename = file.name;
    this.loadError = '';
    this.updateTF();
    const failed = error => {
      worker.terminate();
      this.loading = null;
      this.loadError = error || 'Could not read the Gaussian PLY.';
      this.updateTF();
      renderDisplays();
    };
    worker.onerror = event => failed(event.message);
    worker.onmessage = ({data}) => {
      if (data.error) {
        failed(data.error);
        return;
      }
      try {
        this.install(data.model, worker);
      } catch (error) {
        failed(error.message);
        return;
      }
      this.loading = null;
      this.updateTF();
      view.invalidate(true);
      renderDisplays();
    };
    worker.postMessage({file, textureLimit:view.renderer.capabilities.maxTextureSize});
    renderDisplays();
  }
  install({packed,width,height,texels,degree,indices}, worker) {
    const texture = new T.DataTexture(packed, width, height, T.RGBAFormat, T.FloatType);
    texture.needsUpdate = true;
    const geometry = new T.InstancedBufferGeometry();
    // A quad spanning almost 3.33 standard deviations on each side.
    const radius = 3.33;
    geometry.setAttribute('position',new T.Float32BufferAttribute([
      -radius,-radius,0, radius,-radius,0, radius,radius,0, -radius,radius,0
    ],3));
    geometry.setIndex([0,1,2,0,2,3]);
    const index = new T.InstancedBufferAttribute(indices,1).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute('splatIndex',index);
    geometry.instanceCount = indices.length;
    const uniforms = {
      splatData:{value:texture}, textureWidth:{value:width}, texelsPerSplat:{value:texels},
      viewport:{value:new T.Vector2()}, viewToModel:{value:new T.Matrix3()}
    };
    const material = new T.ShaderMaterial({
      glslVersion:T.GLSL3, defines:{SH_DEGREE:degree}, uniforms,
      vertexShader:gaussianVertexShader, fragmentShader:gaussianFragmentShader,
      transparent:true, depthWrite:false
    });
    const mesh = new T.Mesh(geometry,material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    this.releaseModel();
    this.mesh = mesh;
    this.texture = texture;
    this.worker = worker;
    this.loadedFile = this.filename;
    this.count = indices.length;
    this.stats.received = 1;
    this.group.add(mesh);

    const modelView = new T.Matrix4(), depthAxis = new V(), lastSorted = new V();
    let sorting = false;
    worker.onmessage = ({data}) => {
      sorting = false;
      if (data.error) {
        this.loadError = data.error;
        this.updateTF();
        renderDisplays();
        return;
      }
      index.array.set(data.order);
      index.needsUpdate = true;
      view.invalidate();
    };
    worker.onerror = event => {
      this.loadError = event.message || 'Gaussian depth sorting stopped.';
      this.updateTF();
      renderDisplays();
    };
    mesh.onBeforeRender = (renderer, scene, camera) => {
      renderer.getDrawingBufferSize(uniforms.viewport.value);
      modelView.multiplyMatrices(camera.matrixWorldInverse,mesh.matrixWorld);
      uniforms.viewToModel.value.setFromMatrix4(modelView).invert();
      const m = modelView.elements;
      depthAxis.set(m[2],m[6],m[10]).normalize();
      if (!sorting && lastSorted.distanceToSquared(depthAxis) > 1e-6) {
        lastSorted.copy(depthAxis);
        sorting = true;
        worker.postMessage({direction:depthAxis.toArray()});
      }
    };
  }
  releaseModel() {
    this.worker?.terminate();
    this.texture?.dispose();
    if (this.mesh) dispose(this.mesh);
  }
  destroy() {
    this.loading?.terminate();
    this.releaseModel();
    this.mesh = null;
    super.destroy();
  }
}
