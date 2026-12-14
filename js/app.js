
/* Zwei Punktlichter kreisen um die Szene, Phong- oder Toon-Shading im Fragment-Shader */


var app = (function () {

  var canvas, gl, prog;

  var models = [];
  var lightModels = [];

  var toon = false;

  var illumination = {
    ambientLight : [.5, .5, .5],
    light : [
      {isOn : true, position : [3., 1., 3.], color : [1., 1., 1.]},
      {isOn : true, position : [-3., 1., -3.], color : [1., 1., 1.]}
    ]
  };

  // Beide Lichter liegen auf einem Kreis um die Y-Achse, um 180 Grad versetzt
  var lightOrbit = {
    angle : Math.PI / 4,
    step : Math.PI / 36,
    radius : Math.sqrt(18),
    height : 1
  };

  var camera = {
    eye : [0, 2.2, 4.5],
    center : [0, .5, 0],
    up : [0, 1, 0],
    aspect : 1,
    zAngle : Math.PI / 8,
    distance : 4.5,
    fovy : 60 * Math.PI / 180,
    near : 0.5,
    far : 30,
    vMatrix : mat4.create(),
    pMatrix : mat4.create()
  };

  var START_ANGLE = camera.zAngle;
  var START_HEIGHT = camera.eye[1];

  var LIMITS = {
    heightMin : 0.3, heightMax : 8,
    deltaRotate : Math.PI / 36,
    deltaHeight : 0.3
  };

  function start() {
    try {
      init();
      render();
    } catch (error) {
      showFatal('Die Anwendung konnte nicht gestartet werden: ' + error.message);
      console.error(error);
    }
  }

  function init() {
    initWebGL();
    initShaderProgram();
    initUniforms();
    initModels();
    initPipeline();
    initEventHandler();
  }

  function initWebGL() {
    canvas = document.getElementById('canvas');
    gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) {
      throw new Error('WebGL wird nicht unterstützt.');
    }
  }

  function initShaderProgram() {
    var vs = initShader(gl.VERTEX_SHADER, 'vertexshader');
    var fs = initShader(gl.FRAGMENT_SHADER, 'fragmentshader');

    prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPosition');
    gl.linkProgram(prog);

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error('Shader-Programm: ' + gl.getProgramInfoLog(prog));
    }
    gl.useProgram(prog);
  }

  function initShader(shaderType, sourceTagId) {
    var shader = gl.createShader(shaderType);
    var source = document.getElementById(sourceTagId).text;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(sourceTagId + ': ' + gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function initUniforms() {
    prog.pMatrixUniform = gl.getUniformLocation(prog, 'uPMatrix');
    prog.mvMatrixUniform = gl.getUniformLocation(prog, 'uMVMatrix');
    prog.nMatrixUniform = gl.getUniformLocation(prog, 'uNMatrix');
    prog.toonUniform = gl.getUniformLocation(prog, 'uToon');
    prog.konturUniform = gl.getUniformLocation(prog, 'uKontur');

    // Light.
    prog.ambientLightUniform = gl.getUniformLocation(prog, 'ambientLight');
    prog.lightUniform = [];
    for (var j = 0; j < illumination.light.length; j++) {
      var lightNb = 'light[' + j + ']';
      var l = {};
      l.isOn = gl.getUniformLocation(prog, lightNb + '.isOn');
      l.position = gl.getUniformLocation(prog, lightNb + '.position');
      l.color = gl.getUniformLocation(prog, lightNb + '.color');
      prog.lightUniform[j] = l;
    }

    // Material.
    prog.materialKaUniform = gl.getUniformLocation(prog, 'material.ka');
    prog.materialKdUniform = gl.getUniformLocation(prog, 'material.kd');
    prog.materialKsUniform = gl.getUniformLocation(prog, 'material.ks');
    prog.materialKeUniform = gl.getUniformLocation(prog, 'material.ke');
  }

  function createPhongMaterial(material) {
    material = material || {};
    material.ka = material.ka || [0.3, 0.3, 0.3];
    material.kd = material.kd || [0.6, 0.6, 0.6];
    material.ks = material.ks || [0.8, 0.8, 0.8];
    material.ke = material.ke || 10.;
    return material;
  }

  function initModels() {
    var mRed = createPhongMaterial({ka : [.3, 0., 0.], kd : [1., 0., 0.]});
    var mGreen = createPhongMaterial({ka : [0., .3, 0.], kd : [0., 1., 0.]});
    var mBlue = createPhongMaterial({ka : [0., 0., .3], kd : [0., 0., 1.]});
    var mWhite = createPhongMaterial({ka : [1., 1., 1.], kd : [.5, .5, .5], ks : [0., 0., 0.]});
    // Nur ambient, damit die Lichtmarker immer gleich hell sind
    var mLamp = createPhongMaterial({ka : [2., 2., 1.4], kd : [0., 0., 0.], ks : [0., 0., 0.]});

    createModel('torus', [0, .75, 0], [0, 0, 0], [1, 1, 1], mRed, true);
    createModel('sphere', [-1.25, .5, 0], [0, 0, 0], [.5, .5, .5], mGreen, true);
    createModel('sphere', [1.25, .5, 0], [0, 0, 0], [.5, .5, .5], mBlue, true);
    createModel('plane', [0, 0, 0], [0, 0, 0], [.5, 1, .5], mWhite, false);

    for (var j = 0; j < illumination.light.length; j++) {
      lightModels.push(createModel('sphere', [0, 0, 0], [0, 0, 0], [.1, .1, .1], mLamp, false));
    }
    updateLights();
  }

  function createModel(geometryname, translate, rotate, scale, material, kontur) {
    var model = {};
    model.material = material;
    model.kontur = kontur;
    initDataAndBuffers(model, geometryname);
    initTransformations(model, translate, rotate, scale);

    models.push(model);
    return model;
  }

  function initTransformations(model, translate, rotate, scale) {
    model.translate = translate;
    model.rotate = rotate;
    model.scale = scale;

    model.mMatrix = mat4.create();
    model.mvMatrix = mat4.create();
    model.nMatrix = mat3.create();
  }

  function initDataAndBuffers(model, geometryname) {
    window[geometryname]['createVertexData'].apply(model);

    model.vboPos = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboPos);
    gl.bufferData(gl.ARRAY_BUFFER, model.vertices, gl.STATIC_DRAW);
    prog.positionAttrib = gl.getAttribLocation(prog, 'aPosition');
    gl.enableVertexAttribArray(prog.positionAttrib);

    model.vboNormal = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboNormal);
    gl.bufferData(gl.ARRAY_BUFFER, model.normals, gl.STATIC_DRAW);
    prog.normalAttrib = gl.getAttribLocation(prog, 'aNormal');
    gl.enableVertexAttribArray(prog.normalAttrib);

    model.iboTris = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, model.iboTris);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.indicesTris, gl.STATIC_DRAW);
    model.iboTris.numberOfElements = model.indicesTris.length;

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
  }

  function initPipeline() {
    gl.clearColor(0.95, 0.95, 0.95, 1);

    gl.frontFace(gl.CCW);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    resizeCanvas();
  }

  function initEventHandler() {
    window.onkeydown = function (evt) {
      if (evt.ctrlKey || evt.altKey || evt.metaKey) {
        return;
      }
      var handled = true;

      switch (evt.key) {
        case 'l':
        case 'L':
          lichterBewegen();
          break;
        case 't':
        case 'T':
          toggleToon();
          break;
        case 'ArrowLeft':
          drehen(-1);
          break;
        case 'ArrowRight':
          drehen(1);
          break;
        case 'ArrowUp':
          hoehe(1);
          break;
        case 'ArrowDown':
          hoehe(-1);
          break;
        case 'r':
        case 'R':
          resetView();
          break;
        default:
          handled = false;
      }

      if (handled) {
        evt.preventDefault();
      }
    };

    var resize = function () {
      resizeCanvas();
      render();
    };
    window.addEventListener('resize', resize);
    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(resize).observe(canvas);
    }
  }

  // Lichtpositionen in Weltkoordinaten, unabhängig von der Kamera
  function updateLights() {
    for (var j = 0; j < illumination.light.length; j++) {
      var a = lightOrbit.angle + j * Math.PI;
      var pos = [
        lightOrbit.radius * Math.cos(a),
        lightOrbit.height,
        lightOrbit.radius * Math.sin(a)
      ];
      illumination.light[j].position = pos;
      lightModels[j].translate = pos;
    }
  }

  function lichterBewegen() {
    lightOrbit.angle = (lightOrbit.angle + lightOrbit.step) % (2 * Math.PI);
    updateLights();
    render();
  }

  function toggleToon() {
    toon = !toon;
    render();
  }

  function drehen(dir) {
    camera.zAngle += dir * LIMITS.deltaRotate;
    render();
  }

  function hoehe(dir) {
    camera.eye[1] = clamp(camera.eye[1] + dir * LIMITS.deltaHeight,
      LIMITS.heightMin, LIMITS.heightMax);
    render();
  }

  function resetView() {
    camera.zAngle = START_ANGLE;
    camera.eye[1] = START_HEIGHT;
    render();
  }

  function calculateCameraOrbit() {
    var x = 0, z = 2;
    camera.eye[x] = camera.center[x] + camera.distance * Math.sin(camera.zAngle);
    camera.eye[z] = camera.center[z] + camera.distance * Math.cos(camera.zAngle);
  }

  function setProjection() {
    mat4.perspective(camera.pMatrix, camera.fovy, camera.aspect, camera.near, camera.far);
    gl.uniformMatrix4fv(prog.pMatrixUniform, false, camera.pMatrix);
  }

  function render() {
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    setProjection();
    calculateCameraOrbit();
    mat4.lookAt(camera.vMatrix, camera.eye, camera.center, camera.up);

    gl.uniform1i(prog.toonUniform, toon);

    // Set light uniforms.
    gl.uniform3fv(prog.ambientLightUniform, illumination.ambientLight);
    for (var j = 0; j < illumination.light.length; j++) {
      gl.uniform1i(prog.lightUniform[j].isOn, illumination.light[j].isOn);
      // Lichtposition in Kamera-Koordinaten transformieren.
      var lightPos = [].concat(illumination.light[j].position);
      lightPos.push(1.0);
      vec4.transformMat4(lightPos, lightPos, camera.vMatrix);
      lightPos.pop();
      gl.uniform3fv(prog.lightUniform[j].position, lightPos);
      gl.uniform3fv(prog.lightUniform[j].color, illumination.light[j].color);
    }

    for (var i = 0; i < models.length; i++) {
      updateTransformations(models[i]);

      gl.uniformMatrix4fv(prog.mvMatrixUniform, false, models[i].mvMatrix);
      gl.uniformMatrix3fv(prog.nMatrixUniform, false, models[i].nMatrix);
      gl.uniform1i(prog.konturUniform, models[i].kontur);

      // Material.
      gl.uniform3fv(prog.materialKaUniform, models[i].material.ka);
      gl.uniform3fv(prog.materialKdUniform, models[i].material.kd);
      gl.uniform3fv(prog.materialKsUniform, models[i].material.ks);
      gl.uniform1f(prog.materialKeUniform, models[i].material.ke);

      draw(models[i]);
    }

    updateControls();
    infosAktualisieren();
  }

  function updateTransformations(model) {
    var mMatrix = model.mMatrix;
    var mvMatrix = model.mvMatrix;

    mat4.identity(mMatrix);
    mat4.identity(mvMatrix);

    mat4.translate(mMatrix, mMatrix, model.translate);
    mat4.rotateX(mMatrix, mMatrix, model.rotate[0]);
    mat4.rotateY(mMatrix, mMatrix, model.rotate[1]);
    mat4.rotateZ(mMatrix, mMatrix, model.rotate[2]);
    mat4.scale(mMatrix, mMatrix, model.scale);

    mat4.multiply(mvMatrix, camera.vMatrix, mMatrix);
    mat3.normalFromMat4(model.nMatrix, mvMatrix);
  }

  function draw(model) {
    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboPos);
    gl.vertexAttribPointer(prog.positionAttrib, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, model.vboNormal);
    gl.vertexAttribPointer(prog.normalAttrib, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, model.iboTris);
    gl.drawElements(gl.TRIANGLES, model.iboTris.numberOfElements, gl.UNSIGNED_SHORT, 0);
  }

  function resizeCanvas() {
    var scale = Math.min(2, window.devicePixelRatio || 1);
    var width = Math.max(1, Math.round(canvas.clientWidth * scale));
    var height = Math.max(1, Math.round(canvas.clientHeight * scale));

    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    camera.aspect = canvas.width / canvas.height;
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function updateControls() {
    var knopf = document.getElementById('btnToon');
    knopf.innerHTML = toon ? 'Toon-Shading aus (T)' : 'Toon-Shading an (T)';
    knopf.style.background = toon ? '#2b6cb0' : '#4a5568';
    knopf.style.color = toon ? '#ffffff' : '#dbe4ee';
  }

  function infosAktualisieren() {
    var grad = lightOrbit.angle * 180 / Math.PI;
    var p = illumination.light[0].position;

    var html = '<b>Shading:</b> ' + (toon ? 'Toon' : 'Phong') + '<br>'
             + '<b>Winkel der Lichter:</b> ' + grad.toFixed(0) + '&deg; / '
             + ((grad + 180) % 360).toFixed(0) + '&deg;<br>'
             + '<b>Licht 1:</b> (' + p[0].toFixed(2) + ', ' + p[1].toFixed(2) + ', ' + p[2].toFixed(2) + ')';

    document.getElementById('werte').innerHTML = html;
  }

  function showFatal(text) {
    var box = document.getElementById('webgl-error');
    if (!box) return;
    box.textContent = text;
    box.hidden = false;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }


  return {
    start : start,
    lichterBewegen : lichterBewegen,
    toggleToon : toggleToon,
    drehen : drehen,
    hoehe : hoehe,
    resetView : resetView
  };

}());
