"""Build the Polka landing illustration from scratch in a fresh Blender 5.3 session.

blender --background --factory-startup --python-exit-code 1 --python scripts/site_art.py -- preview
Replace preview with cover or motion to write the public WebP assets.
"""
import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector

if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError('Use --background --factory-startup without a .blend file')
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build' / 'art'
OUT.mkdir(exist_ok=True, parents=True)
mode = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'preview'
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
S.render.engine = 'CYCLES'
S.cycles.samples = 14
S.cycles.max_bounces = 5
S.cycles.use_denoising = True
S.cycles.use_adaptive_sampling = True
S.cycles.adaptive_threshold = .012
S.cycles.use_animated_seed = False
S.render.film_transparent = True
S.render.image_settings.file_format = 'PNG'
S.render.image_settings.color_mode = 'RGBA'
S.render.resolution_percentage = 100
S.view_settings.view_transform = 'Khronos PBR Neutral'
S.view_settings.exposure = -.08
S.world = bpy.data.worlds.new('Studio')
S.world.use_nodes = True
S.world.node_tree.nodes.get('Background').inputs['Strength'].default_value = .29
S.world.node_tree.nodes.get('Background').inputs['Color'].default_value = (.78, .82, .9, 1)
try:
    cfg = bpy.context.preferences.addons['cycles'].preferences
    cfg.compute_device_type = 'OPTIX'
    cfg.refresh_devices()
    for device in cfg.devices:
        device.use = device.type == 'OPTIX'
    if any(d.use for d in cfg.devices):
        S.cycles.device = 'GPU'
except (RuntimeError, TypeError):
    pass
S.render.use_persistent_data = True
rad = math.radians
sin = math.sin
cos = math.cos
tau = math.tau


def rgb(code):
    return tuple(((int(code[i:i + 2], 16) / 255 + .055) / 1.055) ** 2.4 for i in [0, 2, 4]) + (1,)


def surface(hexcode, rough=.42, grain=0, metal=0, art=''):
    m = bpy.data.materials.new(art or hexcode)
    m.use_nodes = True
    nodes = m.node_tree.nodes
    connect = m.node_tree.links.new
    shader = nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = rgb(hexcode)
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = metal
    if grain:
        texture = nodes.new('ShaderNodeTexNoise')
        texture.inputs['Scale'].default_value = 175
        texture.inputs['Detail'].default_value = 2
        coord = nodes.new('ShaderNodeTexCoord')
        connect(coord.outputs['Object'], texture.inputs['Vector'])
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = grain
        bump.inputs['Distance'].default_value = .009
        connect(texture.outputs['Fac'], bump.inputs['Height'])
        connect(bump.outputs['Normal'], shader.inputs['Normal'])
    if art:
        image = nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(str(ROOT / f'public/examples/{art}.jpg'))
        connect(image.outputs['Color'], shader.inputs['Base Color'])
    return m


def add(name, data, parent, location):
    obj = bpy.data.objects.new(name, data)
    S.collection.objects.link(obj)
    obj.parent = parent
    obj.location = location
    return obj


def sheet(parent, points, xyz, depth, material, bevel=.006, name='Paper', uv=False):
    """Closed sheet with an edge highlight. Front is the negative Y face."""
    verts = [(x, y, z) for y in (-depth / 2, depth / 2) for x, z in points]
    n = len(points)
    faces = [list(range(n)), list(reversed(range(n, 2 * n)))]
    for i in range(n):
        j = (i + 1) % n
        faces.append([i, i + n, j + n, j])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(material)
    if uv:
        layer = mesh.uv_layers.new(name='Print')
        width = 2 * max(p[0] for p in points)
        height = 2 * max(p[1] for p in points)
        for loop in mesh.loops:
            x, _, z = verts[loop.vertex_index]
            layer.data[loop.index].uv = (.5 + x / width, .5 + z / height)
    obj = add(name, mesh, parent, xyz)
    if bevel:
        edge = obj.modifiers.new('Soft edges', 'BEVEL')
        edge.width = min(bevel, depth * .48)
        edge.segments = 4
        edge.harden_normals = True
        obj.modifiers.new('Card normals', 'WEIGHTED_NORMAL')
    return obj


def rect(w, h, r):
    vertices = []
    for i, (x, z) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for k in range(13):
            a = tau * (i + k / 12) / 4
            vertices.append((x * (w / 2 - r) + cos(a) * r, z * (h / 2 - r) + sin(a) * r))
    return vertices


def panel(parent, xyz, w, h, r, depth, mat, **kw):
    return sheet(parent, rect(w, h, r), xyz, depth, mat, **kw)


def wire(parent, name, path, radius, mat, smooth=False):
    curve = bpy.data.curves.new(name, type='CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 4
    curve.resolution_u = 8
    spline = curve.splines.new('BEZIER' if smooth else 'POLY')
    if smooth:
        spline.bezier_points.add(len(path) - 1)
        for anchor, co in zip(spline.bezier_points, path):
            anchor.co = co
            anchor.handle_left_type = anchor.handle_right_type = 'AUTO'
    else:
        spline.points.add(len(path) - 1)
        for anchor, co in zip(spline.points, path):
            anchor.co = (*co, 1)
    curve.materials.append(mat)
    return add(name, curve, parent, (0, 0, 0))


def print_card(name, size, art):
    group = add(name, None, None, (0, 0, 0))
    w = size
    h = (w - .2) * 388 / 700
    panel(group, (0, 0, -.09), w, h + .38, .061, .044, cream, bevel=.016)
    panel(group, (0, -.023, 0), w - .2, h, .017, .001, surface('ffffff', .53, 0, art=art),
          name='Photograph', uv=True, bevel=0)
    return group


def light(name, pos, watt, size, color, target=(0, 0, 2)):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = watt
    data.size = size
    data.color = color
    obj = add(name, data, None, pos)
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('-Z', 'Y').to_euler()


mint = surface('A2E7BE', .34, .18)
back_mint = surface('78C994', .42, .11)
fold = surface('579475', .55, .1)
logo = surface('163D2D', .36, .12)
graphite = surface('353A37')
cream = surface('FFFDF3', .54, .08)
note = surface('FFE080', .53, .1)
pencil = surface('594B30')
red = surface('FF6635', .39, .03)
clip = surface('CED1CD', .18, 0, .94)
grid = surface('E1C66A')
tint = surface('8A989E')
light('Softbox', (-4, -4.5, 8), 725, 3.9, (1, .95, .88))
light('Window', (4.5, -4, 5.5), 188, 3.6, (.85, .91, 1))
light('Rim', (2.1, 3.8, 6), 705, 3.5, (1, .97, .87))
light('Reflector', (-4, 2.5, 1.9), 120, 2.5, (.82, .91, 1))
light('Bounce', (0, -4, -.6), 76, 4, (1, .95, .8))

# The front and rear leaves tilt around the two edges of the spine.
front = add('Pocket', None, None, (0, -.27, 0))
rear = add('Rear', None, None, (0, .27, 0))
rear.rotation_euler.x = rad(-7)
outline = rect(4.64, 2.8, .165)
tab = []
for k in range(25):
    a = k / 24
    tab.append((-.43 - .45 * a, 1.4 + .32 * (.5 - .5 * cos(a * math.pi))))
outline = outline[:13] + tab + [(x, y + .32) for x, y in outline[13:26]] + outline[26:]
sheet(rear, outline, (0, 0, 1.4), .079, back_mint, .032, 'Tab')
panel(front, (0, 0, 1.135), 4.65, 2.27, .165, .11, mint, bevel=.048, name='Front')
panel(None, (0, 0, .04), 4.51, .65, .072, .087, back_mint,
      name='Spine', bevel=.029).rotation_euler.x = rad(90)
for x in (-.289, -.051, .251):
    bar = panel(front, (x, -.064, 1.23), .135, .651, .034, .027, logo, name='Foil')
    if x > .2:
        bar.rotation_euler.y = rad(-18)
for z in [.176, .224]:
    panel(front, (0, -.054, z), 4.3, .019, .008, .014, back_mint, name='Groove')

# Accordion side gussets, updated with each pose of the cover.
sides = []
for direction in (-1, 1):
    for k in range(4):
        mesh = bpy.data.meshes.new('Pleat')
        mesh.from_pydata([(0, 0, 0)] * 4, [], [(0, 1, 2, 3)])
        mesh.materials.append(fold if k % 2 == 0 else back_mint)
        leaf = add('Accordion', mesh, None, (0, 0, 0))
        leaf.modifiers.new('Thickness', 'SOLIDIFY').thickness = .035
        leaf.modifiers.new('Bevel', 'BEVEL').width = .01
        sides.append((direction, k, mesh))

# Behind the lead photo, a film negative, a printout and a bright index tab.
printout = add('Printout', None, None, (0, 0, 0))
panel(printout, (0, 0, 0), 2.56, 3.2, .06, .038, cream)
for i in range(12):
    width = 1.67 if i == 0 else (1.3 if i % 4 == 3 else 2.08)
    panel(printout, (width / 2 - 1.04, -.019, 1.24 - i * .12),
          width, .036 if i else .069, .015, .003, tint if i else graphite)
panel(printout, (.69, -.047, 1.54), .53, .62, .05, .037, red)
film = add('Film', None, None, (0, 0, 0))
panel(film, (0, 0, -.14), 2.52, 1.83, .066, .04, graphite)
panel(film, (0, -.021, -.066), 2.31, 1.28, .022, .002, surface('ffffff', .43, art='morning'),
      uv=True, bevel=0)
for i in range(13):
    panel(film, (-1.099 + i * .183, -.023, .681), .098, .075, .016, .004, cream)
photo = print_card('Forest', 3.12, 'forest')
memo = add('Sketch', None, None, (0, 0, 0))
panel(memo, (0, 0, 0), 1.78, 1.74, .024, .023, note)
for i in range(-6, 7):
    for horizontal in [True, False]:
        xy = (0, -.012, i * .126) if horizontal else (i * .126, -.012, 0)
        panel(memo, xy, 1.774 if horizontal else .006, .006 if horizontal else 1.735,
              .002, .001, grid, bevel=0)


def pen(points, thickness=.014):
    wire(memo, 'Graphite', [(x, -.0132, z) for x, z in points], thickness, pencil, True)


# A quick sketch of the light in the reference image.
pen([(-.435 + cos(i * tau / 13) * .172, .39 + sin(i * tau / 13) * .162)
     for i in range(15)], .017)
for i in range(9):
    a = tau * i / 9
    pen([(-.438 + cos(a) * n, .391 + sin(a) * n) for n in (.231, .311 + cos(i) * .04)])
pen([(-.19, .29), (.047, .237), (.307, .31), (.551, .48)])
pen([(.335, .48), (.571, .504), (.52, .298)])
pen([(-.734, -.189), (-.331, -.12), (-.147, -.172), (.151, .048), (.59, -.063), (.737, .016)])
# Pre-bent wire, running over the upper edge to the back of the photo.
pin = add('Clip hinge', None, photo, (-1.145, 0, .53))
pin.rotation_euler.y = rad(-5)
bend = [(-.042, -.049, .072), (-.042, -.049, .274)]
bend += [(.023 - cos(a * math.pi / 24) * .065, -.05, .274 + .065 * sin(a * math.pi / 24)) for a in range(1, 25)]
bend += [(.088, -.05, -.154)]
bend += [(-.018 + cos(a * math.pi / 24) * .106, -.05, -.154 - .106 * sin(a * math.pi / 24)) for a in range(1, 25)]
bend += [(-.124, -.05, .387)]
bend += [(.004 - cos(a * math.pi / 24) * .128, -.05 + .096 * (a / 24),
          .387 + .128 * sin(a * math.pi / 24)) for a in range(1, 25)]
bend += [(.132, .046, -.106)]
wire(pin, 'Clip', bend, .019, clip)

camera = bpy.data.cameras.new('Studio')
camera.type = 'ORTHO'
S.camera = add('Camera', camera, None, (0, 0, 0))


def pose(t):
    front.rotation_euler.x = rad(6 + 8.5 * t)
    for direction, k, mesh in sides:
        for i, (n, z) in enumerate(((k, .07), (k + 1, .07), (k + 1, 1.95), (k, 1.95))):
            start = -.27 - z * math.tan(front.rotation_euler.x)
            end = .27 - z * math.tan(rear.rotation_euler.x)
            mesh.vertices[i].co = (direction * (2.18 - (n % 2) * .145), start + n * (end - start) / 4, z)
        mesh.update()
    printout.location = (.44 - .43 * t, .395, 1.74 + .971 * t)
    printout.rotation_euler = (rad(-3), rad(5 + t * 1.5), 0)
    film.location = (.773 + .395 * t, .167, 2.36 + .898 * t)
    film.rotation_euler = (rad(-2), rad(4 + 12 * t), 0)
    photo.location = (-.386 - .42 * t, -.066, 2.066 + .928 * t)
    photo.rotation_euler = (rad(3), rad(-4 - 9 * t), 0)
    memo.location = (.875 + .29 * t, -.327 - .154 * t, 1.934 + .652 * t)
    memo.rotation_euler = (rad(7), rad(4 + 5.5 * t), 0)
    look = Vector((0, -.085, 2.205))
    direction = Vector((.71 - .31 * t, -1, .31 + .027 * t))
    S.camera.location = look + direction * 11
    S.camera.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
    camera.ortho_scale = 6.16
    bpy.context.view_layer.update()


def render(dest, width, samples, t, quality=87):
    pose(t)
    S.render.resolution_x = width
    S.render.resolution_y = width * 9 // 10
    S.cycles.samples = samples
    S.render.filepath = str(dest)
    if dest.suffix == '.webp':
        S.render.image_settings.file_format = 'WEBP'
        S.render.image_settings.color_mode = 'RGBA'
        S.render.image_settings.quality = quality
    bpy.ops.render.render(write_still=True)


if mode == 'preview':
    render(OUT / 'preview.png', 800, 12, 1)
    render(OUT / 'closed.png', 800, 12, 0)
elif mode == 'cover':
    render(ROOT / 'site/media/folder.webp', 1500, 64, 1, 93)
    render(ROOT / 'site/media/closed.webp', 1200, 48, 0, 90)
elif mode == 'motion':
    motion = ROOT / 'site' / 'motion'
    motion.mkdir(exist_ok=True, parents=True)
    for frame in range(1, 32):
        render(motion / f'{frame}.webp', 920, 24, frame / 32, 83)
else:
    raise ValueError(mode)
