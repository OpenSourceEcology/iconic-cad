// Snapshot visible triangles in world metres. All generated Python literals
// are numeric arrays or fixed material categories, never project text.
import {Vector3} from 'three';

export function cyclesScene(root,camera,light,groundZ,surface) {
  const groups = new Map();
  root.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const v = new Vector3();
  root.traverseVisible(obj => {
    if (!obj.isMesh || !obj.geometry.attributes.position) return;
    const m = obj.material;
    if (!groups.has(m)) groups.set(m, [surface(m),m.color.toArray(),m.roughness ?? .8,m.metalness ?? 0,[],[]]);
    const [,,,,points,faces] = groups.get(m);
    const start = points.length;
    const {index,attributes:{position}} = obj.geometry;
    for (let i=0;i<position.count;i++) {
      v.fromBufferAttribute(position,i).applyMatrix4(obj.matrixWorld);
      points.push(v.toArray().map(n=>Math.round(n*1000)/1e6));
    }
    for (let i=0;i<(index?.count ?? position.count);i+=3) {
      faces.push([0,1,2].map(k=>start+(index ? index.getX(i+k) : i+k)));
    }
  });
  const sun = light.position.clone().sub(light.target.position).normalize();
  const data = [Array.from(groups.values()),camera.position.clone().multiplyScalar(.001).toArray(),
    camera.quaternion.toArray(),camera.fov,camera.aspect,sun.toArray(),groundZ/1000];
  return `# Iconic CAD · Run in Blender's Scripting workspace, then press F12.
# Optional command line: blender -b -P iconic-home.py -- /absolute/path/home.png
import bpy, math, sys
from mathutils import Vector
groups, eye, q, fov, aspect, sun, ground_z = ${JSON.stringify(data)}
scene = bpy.data.scenes.new('Iconic Home')
if bpy.context.window:
    bpy.context.window.scene = scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 64
scene.cycles.use_denoising = True
scene.render.resolution_x = 2400
scene.render.resolution_y = round(2400 / aspect)
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'AgX'

def attach(name, data):
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    return obj

cam = bpy.data.cameras.new('Design view')
scene.camera = attach('Design view', cam)
scene.camera.location = eye
scene.camera.rotation_mode = 'QUATERNION'
scene.camera.rotation_quaternion = (q[3], *q[:3])
cam.sensor_fit = 'VERTICAL'
cam.lens = cam.sensor_height / (2 * math.tan(math.radians(fov)/2))
cam.clip_start = 0.01
cam.clip_end = 2000

world = scene.world = bpy.data.worlds.new('Daylight')
world.use_nodes = True
env = world.node_tree
sky = env.nodes.new('ShaderNodeTexSky')
sky.sky_type = 'NISHITA'
sky.sun_elevation = math.asin(sun[2])
sky.sun_rotation = math.atan2(sun[0],sun[1])
sky.sun_disc = False
env.links.new(sky.outputs[0],env.nodes.get('Background').inputs[0])
env.nodes.get('Background').inputs[1].default_value = 0.32
light = bpy.data.lights.new('Sun', 'SUN')
light.energy = 4.5
light.angle = math.radians(2)
attach('Sun',light).rotation_euler = Vector(sun).to_track_quat('Z','Y').to_euler()

groups.append(['Meadow',[.17,.24,.095],.95,0,
    [(x,y,ground_z) for x,y in [(-800,-800),(800,-800),(800,800),(-800,800)]],[(0,1,2,3)]])
for name, color, rough, metal, verts, faces in groups:
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = attach(name,mesh)
    mat = bpy.data.materials.new(name)
    mesh.materials.append(mat)
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color,1)
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = metal
    if name == 'Skirt':
        shader.inputs['Base Color'].default_value = (.28,.27,.25,1)
    if name == 'Glass':
        shader.inputs['Transmission Weight'].default_value = .95
        shader.inputs['Roughness'].default_value = .035
        shader.inputs['Metallic'].default_value = 0
    if name in ('Meadow','Timber','Siding','Concrete','Metal roof'):
        pos = tree.nodes.new('ShaderNodeNewGeometry').outputs['Position']
        noise = tree.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 1.5 if name == 'Meadow' else 14
        noise.inputs['Detail'].default_value = 8
        tree.links.new(pos,noise.inputs['Vector'])
        ramp = tree.nodes.new('ShaderNodeValToRGB')
        variation = [.35,1.2] if name == 'Meadow' else [.73,1.03]
        for stop, factor, t in zip(ramp.color_ramp.elements,variation,[.27,.73]):
            stop.color = (*(min(1,c*factor) for c in color),1)
            stop.position = t
        tree.links.new(noise.outputs[0],ramp.inputs[0])
        tree.links.new(ramp.outputs[0],shader.inputs['Base Color'])
        bump = tree.nodes.new('ShaderNodeBump')
        bump.inputs['Distance'].default_value = .04 if name == 'Meadow' else .001
        height = noise.outputs[0]
        if name in ('Siding','Metal roof'):
            separate = tree.nodes.new('ShaderNodeSeparateXYZ')
            tree.links.new(pos,separate.inputs[0])
            def calc(op,a,b):
                node = tree.nodes.new('ShaderNodeMath')
                node.operation = op
                tree.links.new(a,node.inputs[0])
                if isinstance(b,(int,float)):
                    node.inputs[1].default_value = b
                else:
                    tree.links.new(b,node.inputs[1])
                return node.outputs[0]
            span = separate.outputs['X']
            if name == 'Siding':
                span = calc('ADD',span,separate.outputs['Y'])
            repeat = calc('MULTIPLY',span, 8 if name == 'Siding' else 2.5)
            height = calc('LESS_THAN',calc('FRACT',repeat,0),.04)
            mix = tree.nodes.new('ShaderNodeMixRGB')
            tree.links.new(height,mix.inputs[0])
            tree.links.new(ramp.outputs[0],mix.inputs[1])
            mix.inputs[2].default_value = (*(c*.46 for c in color),1)
            tree.links.new(mix.outputs[0],shader.inputs['Base Color'])
            bump.inputs['Distance'].default_value = .004
        tree.links.new(height,bump.inputs['Height'])
        tree.links.new(bump.outputs[0],shader.inputs['Normal'])
if '--' in sys.argv:
    args = sys.argv[sys.argv.index('--')+1:]
    if args:
        scene.render.filepath = args[0]
        scene.render.image_settings.file_format = 'PNG'
        bpy.ops.render.render(scene=scene.name, write_still=True)
`;
}
