"""Build the two GLB assets for 慢慢 Mellow's redesigned diorama scene.

  mossy.glb   — 苔苔, the moss companion, with seasonal accessories
  island.glb  — the floating garden island: cottage, pond, bridge, trees, lantern, path

Run headless with Blender's Python module (bpy):

  /tmp/mellow-bpy/bin/python tools/blender/build_assets.py --out apps/desktop/src/renderer/assets
  /tmp/mellow-bpy/bin/python tools/blender/build_assets.py --preview /tmp/mellow-redesign/blender

Everything is procedural: geometry, vertex colours (the web app replaces materials and shades
from COLOR_0), and markers (empties) for lights, smoke and the character's feet.
Units are metres, Z up while building (glTF export converts to Y up). Front faces -Y.
"""

import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

# ── small helpers ────────────────────────────────────────────────────────────────


def srgb(hex_value):
    h = hex_value.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]

    def lin(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    return tuple(lin(v) for v in c)


def mix(a, b, t):
    t = clamp(t)
    return tuple(a[i] * (1 - t) + b[i] * t for i in range(3))


def clamp(v, lo=0.0, hi=1.0):
    return max(lo, min(hi, v))


def smoothstep(e0, e1, x):
    if e0 == e1:
        return 0.0 if x < e0 else 1.0
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3 - 2 * t)


def _hash3(x, y, z):
    n = math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123
    return n - math.floor(n)


def vnoise(x, y, z):
    xi, yi, zi = math.floor(x), math.floor(y), math.floor(z)
    xf, yf, zf = x - xi, y - yi, z - zi
    u, v, w = xf * xf * (3 - 2 * xf), yf * yf * (3 - 2 * yf), zf * zf * (3 - 2 * zf)

    def h(i, j, k):
        return _hash3(xi + i, yi + j, zi + k)

    x00 = h(0, 0, 0) * (1 - u) + h(1, 0, 0) * u
    x10 = h(0, 1, 0) * (1 - u) + h(1, 1, 0) * u
    x01 = h(0, 0, 1) * (1 - u) + h(1, 0, 1) * u
    x11 = h(0, 1, 1) * (1 - u) + h(1, 1, 1) * u
    y0 = x00 * (1 - v) + x10 * v
    y1 = x01 * (1 - v) + x11 * v
    return y0 * (1 - w) + y1 * w


def fbm(x, y, z, octaves=3):
    total, amp, norm = 0.0, 1.0, 0.0
    for i in range(octaves):
        total += vnoise(x * (2 ** i), y * (2 ** i), z * (2 ** i)) * amp
        norm += amp
        amp *= 0.5
    return total / norm


def shade(amount, warm=0.0):
    """A near-white vertex colour the web app tints with a seasonal material colour."""
    s = clamp(amount, 0.2, 1.4)
    return (s * (1 + 0.05 * warm), s, s * (1 - 0.06 * warm))


def M(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    return (
        Matrix.Translation(Vector(loc))
        @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    )


def look_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()


# ── mesh building ────────────────────────────────────────────────────────────────


class MB:
    """Collects vertices, faces and per-vertex linear colours, then becomes an Object."""

    def __init__(self):
        self.v = []
        self.f = []
        self.c = []
        self.uv = []

    def add(self, verts, faces, colors=None, matrix=None, color=None, uvs=None):
        base = len(self.v)
        for i, p in enumerate(verts):
            p = Vector(p)
            if matrix is not None:
                p = matrix @ p
            self.v.append(p)
            if colors is not None:
                self.c.append(tuple(colors[i]))
            elif color is not None:
                self.c.append(tuple(color))
            else:
                self.c.append((1.0, 1.0, 1.0))
            # 贴图坐标：传进来就用（屋顶的瓦片 UV），否则在 to_object 里按顶点法线做盒投影。
            self.uv.append(tuple(uvs[i]) if uvs is not None and i < len(uvs) else None)
        for face in faces:
            self.f.append(tuple(base + i for i in face))
        return base

    def empty(self):
        return len(self.f) == 0

    def to_object(self, name, material, pivot=None, smooth=True, recalc=False, collection=None, uv_scale=1.0):
        mesh = bpy.data.meshes.new(name)
        verts = [tuple(v) for v in self.v]
        if pivot is not None:
            pv = Vector(pivot)
            verts = [tuple(Vector(v) - pv) for v in self.v]
        mesh.from_pydata(verts, [], self.f)
        mesh.update()
        # UV：没有手写 UV 的顶点按顶点法线的主方向做盒投影（世界单位 × uv_scale），
        # 这样所有可平铺的程序化贴图（草地、灰泥、木纹、石材、屋瓦）都能直接铺上去。
        if self.v:
            uvs_v = []
            for i, v in enumerate(mesh.vertices):
                given = self.uv[i] if i < len(self.uv) else None
                if given is None:
                    n = v.normal
                    ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
                    if az >= ax and az >= ay:
                        given = (v.co.x * uv_scale, v.co.y * uv_scale)
                    elif ax >= ay:
                        given = (v.co.y * uv_scale, v.co.z * uv_scale)
                    else:
                        given = (v.co.x * uv_scale, v.co.z * uv_scale)
                uvs_v.append(given)
            uv_layer = mesh.uv_layers.new(name='UVMap')
            for loop in mesh.loops:
                u, w = uvs_v[loop.vertex_index]
                uv_layer.data[loop.index].uv = (u, w)
        attr = mesh.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
        for i, col in enumerate(self.c):
            attr.data[i].color = (col[0], col[1], col[2], 1.0)
        try:
            mesh.color_attributes.active_color_name = 'Col'
        except Exception:
            pass
        try:
            mesh.color_attributes.render_color_index = 0
        except Exception:
            pass
        for poly in mesh.polygons:
            poly.use_smooth = smooth
        if material is not None:
            mesh.materials.append(get_material(material))
        obj = bpy.data.objects.new(name, mesh)
        if pivot is not None:
            obj.location = Vector(pivot)
        (collection or bpy.context.scene.collection).objects.link(obj)
        if recalc:
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(mesh)
            bm.free()
            mesh.update()
        return obj


_material_cache = {}


def get_material(name):
    if name in _material_cache:
        return _material_cache[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    bsdf = next((n for n in nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is not None:
        vc = nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Col'
        links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
        bsdf.inputs['Roughness'].default_value = 0.75
        if name == 'PottingToolMetal':
            bsdf.inputs['Metallic'].default_value = .52
            bsdf.inputs['Roughness'].default_value = .32
    _material_cache[name] = mat
    return mat


# ── primitives ───────────────────────────────────────────────────────────────────


def lathe_mesh(profile, seg=32, color_fn=None, deform=None):
    """Surface of revolution around Z. Profile runs bottom → top as (radius, z)."""
    verts = []
    colors = []
    rings = []
    for (r, z) in profile:
        if abs(r) < 1e-6:
            rings.append([len(verts)])
            p = Vector((0, 0, z))
            if deform:
                p = deform(p)
            verts.append(p)
            colors.append(color_fn and color_fn(p) or (1, 1, 1))
        else:
            ring = []
            for s in range(seg):
                a = (s / seg) * math.tau
                p = Vector((r * math.cos(a), r * math.sin(a), z))
                if deform:
                    p = deform(p)
                ring.append(len(verts))
                verts.append(p)
                colors.append(color_fn and color_fn(p) or (1, 1, 1))
            rings.append(ring)
    faces = []
    for j in range(len(rings) - 1):
        A, B = rings[j], rings[j + 1]
        if len(A) == 1 and len(B) == 1:
            continue
        if len(A) == 1:
            for s in range(seg):
                faces.append((A[0], B[(s + 1) % seg], B[s]))
        elif len(B) == 1:
            for s in range(seg):
                faces.append((A[s], A[(s + 1) % seg], B[0]))
        else:
            for s in range(seg):
                faces.append((A[s], A[(s + 1) % seg], B[(s + 1) % seg], B[s]))
    return verts, faces, colors


def sphere_mesh(seg=28, rings=18, color_fn=None, deform=None):
    profile = []
    for j in range(rings + 1):
        theta = -math.pi / 2 + math.pi * j / rings
        r = math.cos(theta)
        profile.append((0.0 if j in (0, rings) else r, math.sin(theta)))
    verts, faces, colors = lathe_mesh(profile, seg, color_fn=color_fn, deform=deform)
    if color_fn is None:
        return verts, faces
    return verts, faces, colors


def ico_mesh(subdiv=2):
    t = (1 + 5 ** 0.5) / 2
    verts = [Vector(v).normalized() for v in [
        (-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0),
        (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
        (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1),
    ]]
    faces = [
        (0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11),
        (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
        (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9),
        (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1),
    ]
    for _ in range(subdiv):
        cache = {}
        new_faces = []

        def mid(a, b):
            key = (min(a, b), max(a, b))
            if key not in cache:
                cache[key] = len(verts)
                verts.append(((verts[a] + verts[b]) * 0.5).normalized())
            return cache[key]

        for (a, b, c) in faces:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            new_faces.extend([(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)])
        faces = new_faces
    return verts, faces


def tube_mesh(points, radii, sides=8, cap_start=True, cap_end=True):
    pts = [Vector(p) for p in points]
    if not isinstance(radii, (list, tuple)):
        radii = [radii] * len(pts)
    n = len(pts)
    tangents = []
    for i in range(n):
        if i == 0:
            t = pts[1] - pts[0]
        elif i == n - 1:
            t = pts[-1] - pts[-2]
        else:
            t = pts[i + 1] - pts[i - 1]
        tangents.append(t.normalized() if t.length > 1e-8 else Vector((0, 0, 1)))
    ref = Vector((0, 1, 0)) if abs(tangents[0].z) > 0.9 else Vector((0, 0, 1))
    normal = tangents[0].cross(ref).normalized()
    verts, faces = [], []
    rings = []
    for i in range(n):
        t = tangents[i]
        if i > 0:
            normal = (normal - t * normal.dot(t))
            if normal.length < 1e-6:
                normal = t.cross(Vector((1, 0, 0)))
            normal.normalize()
        binormal = t.cross(normal).normalized()
        ring = []
        for s in range(sides):
            a = (s / sides) * math.tau
            p = pts[i] + normal * (math.cos(a) * radii[i]) + binormal * (math.sin(a) * radii[i])
            ring.append(len(verts))
            verts.append(p)
        rings.append(ring)
    for i in range(n - 1):
        A, B = rings[i], rings[i + 1]
        for s in range(sides):
            faces.append((A[s], A[(s + 1) % sides], B[(s + 1) % sides], B[s]))
    if cap_start:
        c = len(verts)
        verts.append(pts[0])
        for s in range(sides):
            faces.append((c, rings[0][(s + 1) % sides], rings[0][s]))
    if cap_end:
        c = len(verts)
        verts.append(pts[-1])
        for s in range(sides):
            faces.append((c, rings[-1][s], rings[-1][(s + 1) % sides]))
    return verts, faces


def rounded_box_mesh(sx, sy, sz, radius=0.04, segments=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * sx, v.co.y * sy, v.co.z * sz))
    if radius > 0:
        bmesh.ops.bevel(
            bm, geom=list(bm.edges), offset=radius, segments=segments,
            profile=0.5, affect='EDGES', clamp_overlap=True,
        )
    bm.verts.index_update()
    bm.verts.ensure_lookup_table()
    verts = [v.co.copy() for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return verts, faces


def torus_mesh(R=1.0, r=0.2, major=48, minor=12):
    verts, faces = [], []
    for i in range(major):
        a = (i / major) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        for j in range(minor):
            b = (j / minor) * math.tau
            rr = R + r * math.cos(b)
            verts.append(Vector((rr * ca, rr * sa, r * math.sin(b))))
    for i in range(major):
        for j in range(minor):
            a = i * minor + j
            b = ((i + 1) % major) * minor + j
            c = ((i + 1) % major) * minor + (j + 1) % minor
            d = i * minor + (j + 1) % minor
            faces.append((a, b, c, d))
    return verts, faces


def grid_faces(nx, ny, offset=0, flip=False):
    faces = []
    for i in range(nx - 1):
        for j in range(ny - 1):
            a = offset + i * ny + j
            b = offset + (i + 1) * ny + j
            c = offset + (i + 1) * ny + j + 1
            d = offset + i * ny + j + 1
            faces.append((a, d, c, b) if flip else (a, b, c, d))
    return faces


# ── 苔苔 ─────────────────────────────────────────────────────────────────────────

def grain_uvs(verts, axis='x', scale=1.15):
    """木纹 UV：让纹理的 U 方向顺着木料的长轴走（x / y / z），木纹就不会在柱子上横着走。"""
    out = []
    for p in verts:
        if axis == 'x':
            out.append((p.x * scale, (p.y + p.z) * scale * 0.65))
        elif axis == 'y':
            out.append((p.y * scale, (p.x + p.z) * scale * 0.65))
        else:
            out.append((p.z * scale, (p.x + p.y) * scale * 0.65))
    return out


def pet_ball(mesh, at, scale, color, rot=(0, 0, 0), seg=24, rings=16):
    verts, faces = sphere_mesh(seg, rings)
    mesh.add(verts, faces, color=color, matrix=M(at, rot=rot, scale=scale))


def pet_arm_parts(suffix, pivot, hand, forearm, glove, body_material):
    arm = bpy.data.objects.new('Arm' + suffix, None)
    bpy.context.scene.collection.objects.link(arm)
    arm.location = pivot
    parts = [hand]
    for mesh, name, material in ((forearm, 'Forearm', body_material), (glove, 'Glove', 'Glove')):
        obj = mesh.to_object(name + suffix, material, pivot=pivot, recalc=True)
        parts.append(obj)
    for obj in parts:
        obj.parent = arm
        obj.location = (0, 0, 0)
    return [arm, *parts]


def bind_pet_arm(parts, suffix, shoulder, elbow, grip):
    """保留原肩轴；掌心定位骨和屈肘蒙皮供实时举杯，裸臂与冬装共用。"""
    data = bpy.data.armatures.new('TeaArmature' + suffix)
    skin = bpy.data.objects.new('TeaArmature' + suffix, data)
    bpy.context.scene.collection.objects.link(skin)
    skin.parent = parts[0]
    skin.location = (0, 0, 0)
    bpy.context.view_layer.objects.active = skin
    bpy.ops.object.mode_set(mode='EDIT')
    anchor = data.edit_bones.new('TeaAnchor' + suffix)
    anchor.head, anchor.tail = (0, 0, 0), (0, 0, 0.12)
    upper = data.edit_bones.new('TeaUpper' + suffix)
    upper.head, upper.tail = (0, 0, 0), elbow - shoulder
    upper.parent = anchor
    lower = data.edit_bones.new('TeaLower' + suffix)
    lower.head, lower.tail = elbow - shoulder, grip - shoulder
    lower.parent = upper
    lower.use_connect = True
    palm = data.edit_bones.new('TeaGrip' + suffix)
    palm.head, palm.tail = grip - shoulder, grip - shoulder + (grip - elbow).normalized() * 0.08
    palm.parent = lower
    palm.use_connect = True
    bpy.ops.object.mode_set(mode='OBJECT')
    axis = (grip - shoulder).normalized()
    for part in parts[1:]:
        mod = part.modifiers.new('Tea elbow skin', 'ARMATURE')
        mod.object = skin
        anchor_group = part.vertex_groups.new(name='TeaAnchor' + suffix)
        upper_group = part.vertex_groups.new(name='TeaUpper' + suffix)
        lower_group = part.vertex_groups.new(name='TeaLower' + suffix)
        for vertex in part.data.vertices:
            along = (vertex.co + shoulder - elbow).dot(axis)
            w = smoothstep(-0.12, 0.13, along)
            # 从身体内部的肩根渐变到活动肩，探手时不会把整条胳膊拉离身体。
            pin = 1 - smoothstep(0.02, 0.25, vertex.co.dot(axis))
            if pin > 0:
                anchor_group.add([vertex.index], (1 - w) * pin, 'REPLACE')
            if w < 1 and pin < 1:
                upper_group.add([vertex.index], (1 - w) * (1 - pin), 'REPLACE')
            if w > 0:
                lower_group.add([vertex.index], w, 'REPLACE')
    return skin


def pet_mitten(wrist, axis, side, size):
    glove = MB()
    cuff, yarn, thumb_tint = srgb('#f3dfbd'), srgb('#a84531'), srgb('#b9553d')
    turn = Vector((0, 0, 1)).rotation_difference(axis).to_matrix().to_4x4()
    wrist_frame = Matrix.Translation(wrist) @ turn
    v, f = torus_mesh(R=size * 0.87, r=size * 0.16, major=32, minor=10)
    for offset in (-0.34, -0.11):
        glove.add(v, f, color=cuff, matrix=wrist_frame @ Matrix.Translation((0, 0, size * offset)))
    v, f = sphere_mesh(24, 16)
    glove.add(v, f, color=yarn, matrix=wrist_frame @ M((0, 0, size * 0.44), scale=(size, size * 0.88, size * 1.13)))
    thumb = wrist + axis * (size * 0.40) + Vector((-side * 0.65, -0.49, 0.04)) * size
    pet_ball(glove, thumb, (size * 0.56, size * 0.57, size * 0.67), thumb_tint, rot=(0, side * 0.46, 0))
    return glove


def moss_arms(cream):
    objs = []
    for side, suffix in ((-1, 'L'), (1, 'R')):
        shoulder = Vector((side * 0.8, -0.05, 0.86))
        points = [shoulder + Vector((side * x, y, z)) for x, y, z in
                  ((0, 0, 0), (0.16, -0.06, -0.1), (0.3, -0.1, -0.22), (0.39, -0.13, -0.34))]
        radii = [0.16, 0.155, 0.145, 0.12]
        bare, forearm = MB(), MB()
        v, f = tube_mesh(points, radii, sides=16)
        bare.add(v, f, color=cream)
        pet_ball(bare, points[-1], (0.125, 0.12, 0.125), cream)
        wrist = points[-2].lerp(points[-1], 0.37)
        axis = (wrist - points[-2]).normalized()
        v, f = tube_mesh(points[:-1] + [wrist], radii[:-1] + [0.127], sides=16)
        forearm.add(v, f, color=cream)
        hand = bare.to_object('Hand' + suffix, 'MossyBody', pivot=shoulder, recalc=True)
        parts = pet_arm_parts(suffix, shoulder, hand, forearm, pet_mitten(wrist, axis, side, 0.153), 'MossyBody')
        objs += parts
        objs.append(bind_pet_arm(parts, suffix, shoulder, points[1].lerp(points[2], 0.45), points[-1]))
    return objs


def fuse_naiwa(mesh, name, material, color_at, voxel_size, smooth_passes, mesh_ratio, pivot=None):
    # 体素融合后重建顶点色，让腿根和趾头用同一片连续曲面。
    obj = mesh.to_object(name, material, recalc=True)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    obj.data.remesh_voxel_size = voxel_size
    bpy.ops.object.voxel_remesh()
    smooth = obj.modifiers.new('Smooth joins', 'SMOOTH')
    smooth.factor = 0.85
    smooth.iterations = smooth_passes
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    decimate = obj.modifiers.new('Simplify surface', 'DECIMATE')
    decimate.ratio = mesh_ratio
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    obj.select_set(False)
    attr = obj.data.color_attributes.get('Col')
    if attr is None:
        attr = obj.data.color_attributes.new(name='Col', type='FLOAT_COLOR', domain='POINT')
    for i, v in enumerate(obj.data.vertices):
        attr.data[i].color = (*color_at(v.co), 1.0)
        if pivot is not None:
            v.co -= pivot
    for poly in obj.data.polygons:
        poly.use_smooth = True
    obj.data.color_attributes.active_color_name = 'Col'
    obj.data.update()
    return obj


def pet_scarf(z, rx, ry, front_dip=0):
    """双层针织围脖包住肩领，两条尾端顺着胸前垂落。"""
    scarf = MB()
    red, edge, oat = srgb('#ba5037'), srgb('#963b29'), srgb('#f3dec0')
    for dy, radius, color in ((0.017, 0.073, red), (-0.052, 0.062, edge)):
        ring = [(rx * math.cos(a), ry * math.sin(a) - 0.015, z + dy + 0.034 * math.sin(a) - front_dip * max(0, -math.sin(a)) ** 2)
                for a in (i * math.tau / 80 for i in range(81))]
        v, f = tube_mesh(ring, radius, sides=12, cap_start=False, cap_end=False)
        scarf.add(v, f, color=color)
    knot = (0.235, -ry - 0.031, z - 0.053 - front_dip)
    pet_ball(scarf, knot, (0.115, 0.08, 0.077), red, rot=(0, 0.15, -0.35))
    for x_offset, width, length, tilt, depth in ((-0.027, 0.158, 0.35, 0.18, 0.135),
                                                  (0.084, 0.14, 0.25, -0.24, 0.092)):
        at = (knot[0] + x_offset, knot[1] - depth, knot[2] - length * 0.44)
        transform = M(at, rot=(-depth / length, tilt, 0.05))
        v, f = rounded_box_mesh(width, 0.056, length, radius=0.025, segments=3)
        scarf.add(v, f, color=red, matrix=transform)
        v, f = rounded_box_mesh(width + 0.004, 0.059, 0.042, radius=0.016, segments=3)
        scarf.add(v, f, color=oat, matrix=transform @ Matrix.Translation((0, -0.003, -length * 0.32)))
        for i in range(5):
            x = width * (0.18 * i - 0.36)
            v, f = tube_mesh([(x, 0, -length * 0.48), (x * 1.12, -0.003, -length * 0.61)], 0.009, sides=7)
            scarf.add(v, f, color=edge, matrix=transform)
    return scarf.to_object('Scarf', 'Scarf', recalc=True)


BODY_C = Vector((0.0, 0.0, 0.92))
BODY_R = Vector((0.92, 0.82, 0.86))


def body_surface_y(x, z):
    h = (z - BODY_C.z) / BODY_R.z
    width = BODY_R.x * (1 - 0.105 * h)
    depth = BODY_R.y * (1 - 0.105 * h)
    return -depth * math.sqrt(max(0.0, 1 - (x / width) ** 2 - h * h))


def build_mossy():
    objs = []

    cream_top, cream_bot = srgb('#fff4de'), srgb('#edcfaa')

    mb = MB()

    def body_deform(p):
        widen = 1 - 0.105 * p.z
        return Vector((p.x * widen, p.y * widen, p.z))

    def body_color(p):
        return mix(cream_bot, cream_top, smoothstep(0.12, 1.5, p.z))

    v, f, c = sphere_mesh(40, 26, color_fn=body_color, deform=body_deform)
    mb.add(v, f, colors=c, matrix=M(BODY_C, scale=tuple(BODY_R)))
    objs.append(mb.to_object('Body', 'MossyBody', recalc=True))

    # 苔帽保留原有帽檐走向，增加边缘厚度和成簇苔叶。
    moss_deep, moss_mid, moss_light = srgb('#2b674f'), srgb('#4e9670'), srgb('#9ace91')

    def cap_theta_max(phi):
        # 沿 Z 轴绕行，负 Y 朝前。
        front = max(0.0, -math.sin(phi))
        back = max(0.0, math.sin(phi))
        return 1.38 + 0.105 * math.sin(3 * phi + 0.42) + 0.042 * math.cos(8 * phi) - 0.29 * front + 0.24 * back

    def cap_point(phi, theta):
        r = 1.0 + 0.044 * math.sin(theta) ** 2 * math.cos(5 * phi + theta)
        return Vector((math.sin(theta) * math.cos(phi) * r, math.sin(theta) * math.sin(phi) * r, math.cos(theta) * r))

    cap_mb = MB()
    seg_c, rows_c = 72, 18
    verts, cols = [], []
    # 帽顶共用一个顶点，再逐圈铺到帽檐。
    ring_start = []
    top = cap_point(0, 0.0)
    verts.append(top)
    cols.append(mix(moss_deep, moss_mid, 0.45))
    for j in range(1, rows_c + 1):
        ring_start.append(len(verts))
        for s in range(seg_c):
            phi = (s / seg_c) * math.tau
            theta = (j / rows_c) * cap_theta_max(phi)
            p = cap_point(phi, theta)
            verts.append(p)
            t = smoothstep(-0.15, 0.92, p.z)
            grain = fbm(p.x * 9 + 4, p.y * 9, p.z * 9)
            cols.append(mix(mix(moss_deep, moss_mid, 0.40 + 0.60 * t), moss_light, t * 0.25 + grain * 0.2))
    faces = []
    for s in range(seg_c):
        faces.append((0, ring_start[0] + s, ring_start[0] + (s + 1) % seg_c))
    for j in range(rows_c - 1):
        A, B = ring_start[j], ring_start[j + 1]
        for s in range(seg_c):
            faces.append((A + s, B + s, B + (s + 1) % seg_c, A + (s + 1) % seg_c))
    cap_scale = Vector((BODY_R.x * 1.045, BODY_R.y * 1.045, BODY_R.z * 1.04))
    cap_M = Matrix.Translation(BODY_C + Vector((0, 0, 0.075))) @ Matrix.Diagonal((cap_scale.x, cap_scale.y, cap_scale.z, 1.0))
    cap_mb.add(verts, faces, colors=cols, matrix=cap_M)

    # 苔叶顺着帽檐生长。叶丛之间保留缓冲，正面露出额头。
    hem = [cap_M @ cap_point(i * math.tau / 96, cap_theta_max(i * math.tau / 96)) for i in range(97)]
    hv, hf = tube_mesh(hem, 0.023, sides=10, cap_start=False, cap_end=False)
    cap_mb.add(hv, hf, color=mix(moss_deep, moss_mid, 0.64))
    # 沿帽檐向内卷到额头，补足侧面的厚度。
    hem_inner = [p.lerp(BODY_C, 0.147) for p in hem[:-1]]
    hem_faces = [(i, i + 96, (i + 1) % 96 + 96, (i + 1) % 96) for i in range(96)]
    cap_mb.add(hem[:-1] + hem_inner, hem_faces, color=mix(moss_deep, moss_mid, 0.27))
    moss_rnd = random.Random(4901)
    leaf_v, leaf_f = sphere_mesh(9, 6, deform=lambda p: Vector((p.x * (1 - 0.23 * p.y), p.y, p.z + 0.32 * p.y)))
    rosettes = [(-2.96, 0.86, 0.24, 13), (-2.48, 0.80, 0.24, 16), (-1.98, 0.87, 0.15, 11),
                (-1.71, 0.51, 0.19, 12), (-0.86, 0.84, 0.15, 12), (-0.40, 0.70, 0.25, 16), (0.18, 0.90, 0.22, 12),
                (0.83, 0.89, 0.22, 12), (1.44, 0.78, 0.27, 14), (2.45, 0.83, 0.30, 16)]
    for phi, relative, spread, count in rosettes:
        for i in range(count):
            angle = i * 2.399963
            r = spread * math.sqrt(i / count)
            a = phi + math.cos(angle) * r
            theta = cap_theta_max(a) * relative + math.sin(angle) * r * 0.64
            p = cap_M @ cap_point(a, theta)
            outward = (p - BODY_C - Vector((0, 0, 0.075))).normalized()
            turn = Vector((0, 0, 1)).rotation_difference(outward).to_matrix().to_4x4()
            size = moss_rnd.uniform(0.054, 0.101) * (1 - 0.24 * i / count)
            tint = moss_rnd.uniform(0.12, 0.58)
            colors = [mix(moss_mid, moss_light, tint + 0.16 * v.y) for v in leaf_v]
            cap_mb.add(leaf_v, leaf_f, colors=colors,
                       matrix=Matrix.Translation(p - outward * 0.002) @ turn
                       @ M(rot=(0, 0, angle), scale=(0.58 * size, size, 0.29 * size)))
    objs.append(cap_mb.to_object('MossCap', 'MossCap'))

    # 原版的小耳朵、眼距和嘴形。
    ears = MB()
    for side in (-1, 1):
        sv, sf = sphere_mesh(18, 12)
        ears.add(sv, sf, color=cream_top, matrix=M((side * 0.875, 0.05, 1.3), rot=(0, side * 0.25, 0), scale=(0.13, 0.155, 0.17)))
    objs.append(ears.to_object('Ears', 'MossyBody', recalc=True))

    eyes = MB()
    pupil, iris = srgb('#1b191c'), srgb('#8c5a3d')
    sv, sf = sphere_mesh(24, 16)
    colors = [mix(pupil, iris, smoothstep(0.42, 0.8, -p.y) * smoothstep(-0.03, 0.62, -p.z) * 0.82) for p in sv]
    for side in (-1, 1):
        eyes.add(sv, sf, colors=colors, matrix=M((side * 0.335, -0.757, 1.085), scale=(0.112, 0.082, 0.138)))
    eye_pivot = (0, -0.837, 1.085)
    objs.append(eyes.to_object('Eyes', 'Eye', pivot=eye_pivot))

    lights = MB()
    for side in (-1, 1):
        sv, sf = sphere_mesh(12, 8)
        lights.add(sv, sf, color=(1, 1, 1), matrix=M((side * 0.335 - 0.033, -0.828, 1.139), rot=(0, -0.28, 0), scale=(0.026, 0.018, 0.034)))
        sv, sf = sphere_mesh(10, 6)
        lights.add(sv, sf, color=srgb('#f8e9cd'), matrix=M((side * 0.335 + 0.032, -0.831, 1.05), scale=(0.012, 0.01, 0.012)))
    objs.append(lights.to_object('EyeLights', 'EyeLight', pivot=eye_pivot))

    blush = MB()
    for side in (-1, 1):
        sv, sf = sphere_mesh(18, 10)
        blush.add(sv, sf, color=srgb('#f39b8f'), matrix=M((side * 0.56, body_surface_y(side * 0.56, 0.905) - 0.018, 0.905),
                          rot=(0, 0, side * 0.30), scale=(0.142, 0.037, 0.09)),
                  uvs=[(0.5 + p.x * 0.5, 0.5 + p.z * 0.5) for p in sv])
    objs.append(blush.to_object('Blush', 'Blush'))

    smile_pts = []
    for i in range(13):
        x = -0.115 + 0.23 * (i / 12)
        z = 0.942 - 0.055 * (1 - (x / 0.115) ** 2)
        smile_pts.append(Vector((x, body_surface_y(x, z) - 0.006, z)))
    sv, sf = tube_mesh(smile_pts, 0.017, sides=8)
    smile = MB()
    smile.add(sv, sf, color=srgb('#4a3628'))
    objs.append(smile.to_object('Smile', 'Smile', pivot=smile_pts[6], recalc=True))

    # 裸手沿用原来的短臂和圆手；冬装在同一肩轴上替换腕部。
    objs += moss_arms(cream_top)

    # 脚掌
    for side, name in ((-1, 'FootL'), (1, 'FootR')):
        pivot = Vector((side * 0.36, -0.12, 0.1))
        sv, sf = sphere_mesh(20, 12)
        mb = MB()
        mb.add(sv, sf, color=cream_top, matrix=M((side * 0.36, -0.27, 0.115), rot=(0, 0, side * 0.22), scale=(0.245, 0.33, 0.15)))
        objs.append(mb.to_object(name, 'MossyBody', pivot=pivot, recalc=True))

    # 芽茎和两片叶子各用自己的动画轴。
    sprout_base = Vector((-0.04, 0.04, 1.72))
    stem_pts = [
        sprout_base,
        sprout_base + Vector((0.02, 0.005, 0.17)),
        sprout_base + Vector((-0.015, 0.01, 0.35)),
        sprout_base + Vector((0.03, 0.0, 0.54)),
    ]
    sv, sf = tube_mesh(stem_pts, [0.042, 0.036, 0.031, 0.026], sides=10)
    mb = MB()
    mb.add(sv, sf, color=srgb('#5a8e3c'))
    objs.append(mb.to_object('Sprout', 'Sprout', pivot=sprout_base, recalc=True))
    tip = stem_pts[-1]

    def leaf_geo(length, width, curl=0.22):
        nx, ny = 14, 8
        leaf_base, leaf_tip, leaf_vein = srgb('#3c6b39'), srgb('#89b458'), srgb('#b7cc75')
        verts, cols = [], []
        for i in range(nx + 1):
            u = i / nx
            w = width * (math.sin(math.pi * u) ** 0.72) * (1 - 0.28 * u)
            for j in range(ny + 1):
                v = (j / ny) * 2 - 1
                x = u * length
                y = v * w * 0.5 * (1 + 0.14 * v * math.sin(math.pi * u))
                midrib = math.exp(-((v / 0.21) ** 2)) * math.sin(math.pi * u)
                z = curl * math.sin(math.pi * u) * 0.43 + 0.065 * (1 - v * v) * math.sin(math.pi * u) - 0.1 * u * u
                z += 0.015 * midrib + 0.04 * v * u * math.sin(math.pi * u)
                verts.append(Vector((x, y, z)))
                col = mix(leaf_base, leaf_tip, clamp(0.24 + 0.58 * u + 0.12 * v))
                cols.append(mix(col, leaf_vein, 0.42 * midrib))
        faces = grid_faces(nx + 1, ny + 1)
        return verts, faces, cols

    for idx, (name, rot, length, width) in enumerate([
        ('LeafA', (0.15, -0.62, 0.3), 0.44, 0.24),
        ('LeafB', (-0.16, -0.72, -2.85), 0.4, 0.22),
    ]):
        lv, lf, lc = leaf_geo(length, width, curl=0.26 if idx == 0 else 0.2)
        mb = MB()
        # 叶子从茎尖长出来：先平移到 tip，再做造型旋转；to_object 的 pivot=tip 会把它们挂回茎尖。
        mb.add(lv, lf, colors=lc, matrix=Matrix.Translation(tip) @ Euler(rot, 'XYZ').to_matrix().to_4x4())
        objs.append(mb.to_object(name, 'Leaf', pivot=tip))

    # 围巾在肩膀上方绕过两侧，前方在嘴下方略微下弯。
    objs.append(pet_scarf(0.976, 0.905, 0.788, front_dip=0.174))

    # 春花沿用原来的位置。
    flower_pos = Vector((-0.55, -0.4, 1.67))
    flower_n = Vector((-0.62, -0.45, 0.68)).normalized()
    fq = Vector((0, 0, 1)).rotation_difference(flower_n).to_matrix().to_4x4()
    petal_mb, core_mb = MB(), MB()
    for i in range(5):
        a = i / 5 * math.tau
        pv, pf = sphere_mesh(14, 8)
        petal_M = (
            Matrix.Translation(flower_pos)
            @ fq
            @ Euler((0, 0, a), 'XYZ').to_matrix().to_4x4()
            @ Matrix.Translation((0.135, 0, 0.02))
            @ Matrix.Diagonal((0.14, 0.1, 0.034, 1.0))
        )
        petal_mb.add(pv, pf, color=srgb('#f7b3c6') if i % 2 == 0 else srgb('#f9c7d4'), matrix=petal_M)
    cv, cf = sphere_mesh(12, 8)
    core_mb.add(cv, cf, color=srgb('#f2c44f'), matrix=Matrix.Translation(flower_pos + flower_n * 0.06) @ Matrix.Diagonal((0.07, 0.07, 0.055, 1.0)))
    # 花瓣下的萼片。
    gv, gf = sphere_mesh(12, 8)
    core_mb.add(gv, gf, color=srgb('#5a8e3c'), matrix=Matrix.Translation(flower_pos - flower_n * 0.02) @ fq @ Matrix.Diagonal((0.1, 0.1, 0.025, 1.0)))
    objs.append(petal_mb.to_object('Flower', 'Flower'))
    objs.append(core_mb.to_object('FlowerCore', 'FlowerCore'))

    # 秋日枫叶夹在嫩芽旁。
    autumn = MB()
    for i, (dx, dy, dz, rz, col) in enumerate([
        (-0.22, 0.06, 0.12, 0.5, srgb('#d96a2b')),
        (-0.16, 0.14, 0.22, -0.4, srgb('#c44c2c')),
        (-0.28, -0.04, 0.2, 1.2, srgb('#e3a33a')),
    ]):
        lv, lf, _ = leaf_geo(0.26, 0.14, curl=0.1)
        m = M((-0.12 + dx, 0.06 + dy, 1.62 + dz), rot=(0.3, -0.5, rz))
        autumn.add(lv, lf, color=col, matrix=m)
    objs.append(autumn.to_object('AutumnLeaves', 'AutumnLeaf'))

    # 夏季草帽斜戴在原来的苔帽上。
    hat_mb = MB()
    straw_l, straw_d, ribbon = srgb('#e6c681'), srgb('#c9a35c'), srgb('#b34c3a')
    brim_profile = [(0.0, 0.0), (0.66, 0.015), (0.68, 0.035), (0.64, 0.055), (0.36, 0.075), (0.33, 0.1), (0.0, 0.1)]
    bv, bf, _ = lathe_mesh(brim_profile, seg=40)
    cols = []
    for p in bv:
        a = math.atan2(p.y, p.x)
        weave = 0.86 + 0.16 * (0.5 + 0.5 * math.sin(a * 46 + p.z * 30)) + 0.06 * math.sin(a * 97)
        cols.append(tuple(c * weave for c in mix(straw_d, straw_l, 0.5 + 0.5 * math.sin(a * 23))))
    hat_M = Matrix.Translation((-0.06, 0.04, 1.79)) @ Euler((0.16, -0.2, 0.3), 'XYZ').to_matrix().to_4x4()
    hat_mb.add(bv, bf, colors=cols, matrix=hat_M)
    rv, rf = torus_mesh(R=0.345, r=0.035, major=36, minor=8)
    hat_mb.add(rv, rf, color=ribbon, matrix=hat_M @ Matrix.Translation((0, 0, 0.115)))
    crown_profile = [(0.33, 0.09), (0.34, 0.15), (0.3, 0.26), (0.18, 0.33), (0.0, 0.345)]
    cv, cf, _ = lathe_mesh(crown_profile, seg=32)
    cols = []
    for p in cv:
        a = math.atan2(p.y, p.x)
        weave = 0.88 + 0.14 * (0.5 + 0.5 * math.sin(a * 46 + p.z * 26))
        cols.append(tuple(c * weave for c in mix(straw_d, straw_l, 0.55 + 0.45 * math.sin(a * 19))))
    hat_mb.add(cv, cf, colors=cols, matrix=hat_M)
    objs.append(hat_mb.to_object('StrawHat', 'StrawHat'))

    return objs


def build_naiwa():
    # 对照 v22 正面与第 55 轮模型：圆拱头顶、鼓起的下腹、深色掌尖。
    golden, amber, palms = srgb('#ffd529'), srgb('#f2a820'), srgb('#69512b')
    material = 'NaiwaBody'
    profile = [(0.36, 0, 0), (0.405, 0.29, 0.24), (0.49, 0.460, 0.379), (0.60, 0.547, 0.450),
               (0.76, 0.602, 0.493), (0.94, 0.619, 0.508), (1.15, 0.593, 0.489),
               (1.39, 0.507, 0.422), (1.55, 0.430, 0.354), (1.69, 0.372, 0.294),
               (1.81, 0.331, 0.272), (1.94, 0.315, 0.268), (2.04, 0.305, 0.262),
               (2.13, 0.279, 0.238), (2.20, 0.222, 0.190), (2.25, 0.151, 0.130),
               (2.273, 0.073, 0.063), (2.28, 0, 0)]
    foot_x = 0.365
    toe_centers = ((-0.066, -0.203), (0.005, -0.229), (0.075, -0.212))
    rings = []
    for i in range(len(profile) - 1):
        z0, x0, y0 = profile[i]
        z1, x1, y1 = profile[i + 1]
        zp, xp, yp = profile[max(0, i - 1)]
        zn, xn, yn = profile[min(len(profile) - 1, i + 2)]
        for j in range(4):
            t = j / 4
            a = (1 + 2*t) * (1 - t)**2
            b = t**2 * (3 - 2*t)
            c = t * (1-t)**2 * (z1 - z0) / (z1 - zp)
            d = -t*t * (1-t) * (z1 - z0) / (zn - z0)
            rings.append((z0 + (z1 - z0) * t, a*x0 + b*x1 + c*(x1-xp) + d*(xn-x0),
                         a*y0 + b*y1 + c*(y1-yp) + d*(yn-y0)))
    rings.append(profile[-1])
    depths = {round(z, 5): (depth / width if width else 1) for z, width, depth in rings}

    def body_color(p):
        base = mix(amber, golden, 0.45 + 0.55 * smoothstep(0.19, 2.06, p.z))
        toe = 0.0
        if p.z < 0.13 and p.y < -0.21:
            for dx, front in toe_centers:
                r = math.hypot((abs(p.x) - foot_x - dx) / 0.045, (p.z - 0.038) / 0.054)
                toe = max(toe, (1 - smoothstep(0.67, 1.18, r)) * smoothstep(0.025, 0.050, front - p.y))
        return mix(base, palms, toe)

    body = MB()
    v, f, _ = lathe_mesh([(x, z) for z, x, _ in rings], seg=80,
                         deform=lambda p: Vector((p.x, p.y * depths[round(p.z, 5)], p.z)))
    body.add(v, f, color=golden)
    for side in (-1, 1):
        # 大腿从腹侧收进脚踝，脚掌和三枚短趾一起落地。
        v, f = sphere_mesh(32, 24, deform=lambda p: Vector((
            p.x * (0.96 + 0.23 * p.z), p.y + 0.17 * p.z, p.z)))
        body.add(v, f, color=golden, matrix=M((side * 0.340, 0.001, 0.325),
                 rot=(-0.10, -side * 0.15, 0), scale=(0.190, 0.223, 0.338)))
        pet_ball(body, (side * foot_x, -0.097, 0.079), (0.141, 0.169, 0.094), golden)
        for index, (dx, y) in enumerate(toe_centers):
            pet_ball(body, (side * (foot_x + dx), y, 0.052),
                     (0.051, 0.071 - index * 0.003, 0.053), golden, seg=24, rings=16)
    base = fuse_naiwa(body, 'Body', material, body_color, 0.0145, 17, 0.22)
    floor = min(v.co.z for v in base.data.vertices)
    for vertex in base.data.vertices:
        vertex.co.z -= floor
    base.data.update()
    # 每个形态键都从基准坐标计算完整位置，避免混入另一只脚或转动轴的位移。
    # 脚掌和趾保持同一个变换，形变只由脚踝向腿根过渡，浅腹所在的区域不参与。
    base.shape_key_add(name='Basis')
    for side, suffix in ((-1, 'L'), (1, 'R')):
        stride = base.shape_key_add(name='Stride' + suffix)
        lift = base.shape_key_add(name='Lift' + suffix)
        pitch = base.shape_key_add(name='FootPitch' + suffix)
        pivot_y, pivot_z = -0.115, 0.071
        angle = -0.22
        cosine, sine = math.cos(angle), math.sin(angle)
        for vertex in base.data.vertices:
            x, y, z = vertex.co
            weight = smoothstep(0.065, 0.181, side * x) * (1 - smoothstep(0.124, 0.455, z))
            stride.data[vertex.index].co = (x, y - 0.18 * weight, z)
            lift.data[vertex.index].co = (x, y, z + 0.079 * weight)
            dy, dz = y - pivot_y, z - pivot_z
            pitch.data[vertex.index].co = (x, y + ((cosine - 1) * dy - sine * dz) * weight,
                                          z + (sine * dy + (cosine - 1) * dz) * weight)
    # 用膝心周围的旋转生成坐姿，而不是把整条腿平移。腿根渐变，脚趾与脚掌始终一起转。
    sit = base.shape_key_add(name='Sit')
    knee_y, knee_z = 0.01, 0.31
    for vertex in base.data.vertices:
        x, y, z = vertex.co
        side = smoothstep(0.08, 0.25, abs(x))
        thigh = side * (1 - smoothstep(0.16, 0.62, z))
        lower_leg = side * (1 - smoothstep(0.13, 0.38, z))
        angle = -0.67 * lower_leg
        dy, dz = y - knee_y, z - knee_z
        c, s = math.cos(angle), math.sin(angle)
        # 小腿折向前，脚踝略反转，把脚掌放平而不是翘起脚尖。
        foot = side * (1 - smoothstep(0.08, 0.17, z))
        ankle = 0.33 * foot
        ca, sa = math.cos(ankle), math.sin(ankle)
        fy, fz = y + 0.095, z - 0.065
        dy += (ca - 1) * fy - sa * fz
        dz += sa * fy + (ca - 1) * fz
        # 腿根仍接在躯干下；沿膝到脚掌渐渐送到凳沿外，再把脚尖顺势放低。
        sit.data[vertex.index].co = (x + math.copysign(0.045 * thigh, x),
                                     knee_y + c * dy - s * dz - 0.045 * thigh - 0.18 * lower_leg,
                                     knee_z + s * dy + c * dz + 0.115 * thigh - 0.075 * lower_leg)
    surface = BVHTree.FromPolygons([v.co for v in base.data.vertices],
                                   [p.vertices for p in base.data.polygons])

    def face_y(x, z):
        hit, _, _, _ = surface.ray_cast(Vector((x, -2, z)), Vector((0, 1, 0)), 2.1)
        if hit is None:
            raise ValueError(f'奶娃面部坐标不在曲面内: {x}, {z}')
        return hit.y

    # 腹斑的轮廓上圆下平，颜色从奶油白过渡到下腹的暖米色。
    belly = MB()
    pale, toast = srgb('#ffedc8'), srgb('#e7c398')
    belly_z = 1.062
    verts, faces, tint = [(0, face_y(0, belly_z) - 0.005, belly_z)], [], [pale]
    segments, bands = 88, 27
    for row in range(1, bands + 1):
        r = row / bands
        for i in range(segments):
            a = i * math.tau / segments
            s = r * math.sin(a)
            z = belly_z + (0.450 if s >= 0 else 0.395) * s
            x = 0.543 * r * math.cos(a) * (1 - 0.12 * s)
            pos = Vector((x, face_y(x, z), z))
            verts.append((pos.x, pos.y - 0.005, pos.z))
            belly_color = mix(toast, pale, smoothstep(0.67, 1.40, z))
            tint.append(mix(belly_color, body_color(pos), smoothstep(0.96, 1, r)))
    for i in range(segments):
        j = (i + 1) % segments
        faces.append((0, i + 1, j + 1))
        for row in range(bands - 1):
            offset = 1 + row * segments
            a, b = offset + i, offset + j
            faces.append((a, a + segments, b + segments, b))
    belly.add(verts, faces, colors=tint)
    objs = [base, belly.to_object('Belly', material, recalc=True)]

    # 原立绘是嵌在脸上的绿色眼圈，黑瞳占大半，眼白和高光只留很细的边缘。
    eyes, lights, smile = MB(), MB(), MB()
    pupil, iris, iris_edge, sclera = (srgb(c) for c in ('#080e08', '#64c644', '#379443', '#b1dc70'))
    eye_x, eye_z = 0.172, 2.070
    for side in (-1, 1):
        x = side * eye_x
        at = Vector((x, face_y(x, eye_z) + 0.013, eye_z))
        turn = M(at, rot=(0, 0, side * 0.20))

        def eye_color(p):
            radial = math.hypot(p.x + 0.015, p.z + 0.04)
            angle = math.atan2(p.z + 0.04, p.x + 0.015)
            fibers = 0.12 * (0.5 + 0.5 * math.sin(18 * angle))
            ring = mix(iris, iris_edge, smoothstep(0.69, 0.84, radial) + fibers * (1 - smoothstep(0.69, 0.84, radial)))
            ring = mix(pupil, ring, smoothstep(0.53, 0.60, radial))
            return mix(ring, sclera, 0.25 * smoothstep(0.89, 1.0, radial))

        v, f, c = sphere_mesh(56, 40, color_fn=eye_color)
        eyes.add(v, f, colors=c, matrix=turn @ M(scale=(0.080, 0.049, 0.085)))
        v, f = sphere_mesh(16, 10)
        lights.add(v, f, color=srgb('#d7eead'), matrix=turn @ M((-0.025, -0.047, 0.022), scale=(0.008, 0.004, 0.008)))
    mouth_z = 1.933
    points, radii = [], []
    for i in range(25):
        t = (i - 12) / 12
        x, z = 0.107 * t, mouth_z + 0.019 * t * t
        points.append((x, face_y(x, z) - 0.004, z))
        radii.append(0.0015 + 0.010 * (1 - t*t))
    v, f = tube_mesh(points, radii, sides=10)
    smile.add(v, f, color=srgb('#68502b'))
    eye_axis = (0, face_y(eye_x, eye_z) - 0.034, eye_z)
    objs += [eyes.to_object('Eyes', 'Eye', pivot=eye_axis), lights.to_object('EyeLights', 'EyeLight', pivot=eye_axis),
             smile.to_object('Smile', 'Smile', pivot=points[12])]

    # 大笑时张嘴。嘴角上翘，深色口腔和下唇内侧的舌头都贴着脸部曲面。
    laugh = MB()
    laugh_z = mouth_z - 0.021
    mouth_center = (0, face_y(0, laugh_z) - 0.009, laugh_z)
    lip, dark, tongue, teeth = (srgb(c) for c in ('#8e5327', '#351814', '#ea8065', '#fff1d7'))
    vertices, colors, faces = [mouth_center], [dark], []
    for band in range(1, 9):
        r = band / 8
        for i in range(48):
            a = i * math.tau / 48
            u, v = r * math.cos(a), r * math.sin(a)
            x = 0.191 * u
            z = laugh_z + (0.058 if v > 0 else 0.095) * v + 0.021 * u * u
            vertices.append((x, face_y(x, z) - 0.007 - 0.004 * r, z))
            pink = (1 - smoothstep(-0.64, -0.27, v)) * (1 - smoothstep(0.23, 0.70, abs(u + 0.08)))
            upper_teeth = smoothstep(0.20, 0.32, v) * (1 - smoothstep(0.72, 0.86, r))
            inside = mix(mix(dark, tongue, pink), teeth, upper_teeth)
            colors.append(mix(inside, lip, smoothstep(0.88, 1, r)))
    for i in range(48):
        j = (i + 1) % 48
        faces.append((0, 1 + i, 1 + j))
        for band in range(7):
            a, b = 1 + 48 * band + i, 1 + 48 * band + j
            faces.append((a, a + 48, b + 48, b))
    laugh.add(vertices, faces, colors=colors)
    objs.append(laugh.to_object('NaiwaLaughMouth', 'Smile', pivot=mouth_center, recalc=True))

    for side, suffix in ((-1, 'L'), (1, 'R')):
        # 肩轴延用原位置，手臂贴着腹侧向下延伸。掌端变深，前三指只留浅沟。
        points = [Vector((side * x, y, z)) for x, y, z in
                  ((0.209, 0.013, 1.687), (0.365, 0.010, 1.549), (0.490, -0.033, 1.414),
                   (0.579, -0.078, 1.278), (0.637, -0.125, 1.137), (0.669, -0.164, 1.005),
                   (0.680, -0.199, 0.883), (0.671, -0.222, 0.768))]
        radii = [0.077, 0.116, 0.126, 0.119, 0.110, 0.101, 0.093, 0.081]
        shoulder, wrist = points[0], points[-1]
        axis = (wrist - points[-2]).normalized()
        bare, forearm, glove = MB(), MB(), pet_mitten(wrist, axis, side, 0.101)
        v, f = tube_mesh(points, radii, sides=24)
        forearm.add(v, f, colors=[body_color(Vector(p)) for p in v])
        hand = wrist + axis * 0.056
        v, f = tube_mesh(points + [hand, wrist + axis * 0.103, wrist + axis * 0.120],
                         radii + [0.077, 0.061, 0.024], sides=24)
        bare.add(v, f, color=golden)
        for i, offset in enumerate((-0.050, 0, 0.050)):
            pet_ball(bare, hand + axis * (0.070 - 0.012 * abs(i - 1)) + Vector((offset, -0.032, 0)),
                     (0.028, 0.047, 0.039), palms, seg=16, rings=12)
        pet_ball(bare, wrist + axis * 0.031 + Vector((-side * 0.057, -0.031, 0.002)),
                 (0.034, 0.044, 0.050), palms, seg=16, rings=12)

        def hand_color(p):
            advance = (p - wrist).dot(axis)
            palm_tint = mix(palms, srgb('#d58d30'), 0.30)
            tint = mix(body_color(p), palm_tint, smoothstep(-0.042, 0.068, advance))
            return mix(tint, palms, 0.85 * smoothstep(0.045, 0.126, advance))

        hand_obj = fuse_naiwa(bare, 'Hand' + suffix, material, hand_color, 0.014, 8, 0.40, pivot=shoulder)
        parts = pet_arm_parts(suffix, shoulder, hand_obj, forearm, glove, material)
        objs += parts
        # 从肩到手腕沿中心线弯曲。裸手与冬装使用同一条抱腹轨迹，掌部也随前臂转向。
        hug = [Vector((side * x, y, z)) for x, y, z in
               ((0.209, 0.013, 1.687), (0.365, 0.010, 1.549), (0.490, -0.037, 1.411),
                (0.594, -0.140, 1.267), (0.637, -0.277, 1.139), (0.578, -0.407, 1.045),
                (0.427, -0.510, 1.038), (0.281, -0.546, 1.097))]
        segments = [b - a for a, b in zip(points, points[1:])]
        rotations = []
        for i in range(len(points)):
            j, k = max(0, i - 1), min(len(points) - 1, i + 1)
            rotations.append((points[k] - points[j]).normalized().rotation_difference(
                (hug[k] - hug[j]).normalized()))
        for part in parts[1:]:
            part.shape_key_add(name='Basis')
            curled = part.shape_key_add(name='Hug')
            for vertex in part.data.vertices:
                p = vertex.co + shoulder
                best = (math.inf, 0, 0)
                for i, delta in enumerate(segments):
                    t = max(0, min(1, (p - points[i]).dot(delta) / delta.length_squared))
                    distance = (p - points[i] - delta * t).length_squared
                    if distance < best[0]:
                        best = distance, i, t
                _, i, t = best
                offset = p - points[i].lerp(points[i + 1], t)
                turn = rotations[i].slerp(rotations[i + 1], t)
                curled.data[vertex.index].co = hug[i].lerp(hug[i + 1], t) + turn @ offset - shoulder
        objs.append(bind_pet_arm(parts, suffix, shoulder, points[3].lerp(points[4], 0.55), wrist + axis * 0.057))

    objs.append(pet_scarf(1.694, 0.407, 0.322, front_dip=0.027))
    return objs


# ── the floating island ──────────────────────────────────────────────────────────

POND_CENTER = (2.16, -1.70)
POND_RADII = (1.71, 1.95)
WATER_Z = -0.13
CHAR_POS = (0.05, 0.42)
HOUSE_POS = (-2.29, 2.16)
HOUSE_ROT = 0.52
HOUSE_SCALE = 1.23
LANTERN_POS = (-1.15, -1.55)
KUN_SCALE = 1.08
TEA_SPOT = (5.38, 1.40)
HERB_SPOT = (-5.02, 0.94)
HERB_ROT = 1.40
# 与渲染端 TEA_LAYOUT.deck 的 x / -z 边界一致。坐席前的进出区留足，桌前只留桌脚所需的宽度。
TEA_DECK_SECTIONS = ((-2.10, 0.02, -1.48, 1.31, 10), (0.02, 1.93, -0.53, 1.31, 9))


def island_flare(theta):
    # 主要沿鲲鹏身长扩地，肩侧增长较少，给羽翼留出摆动空间。
    return 0.18 + 0.055 * math.cos(2 * theta) + 0.025 * math.cos(theta + 0.35)


def boundary_radius(theta):
    old_rim = 5.95 + 0.38 * math.sin(3 * theta + 0.6) + 0.12 * math.sin(5 * theta + 2.0)
    return old_rim * (1 + island_flare(theta)) * (1.052 + 0.014 * math.cos(2 * theta))


def pond_outline(angle):
    return 1 + 0.058 * math.sin(2 * angle + 0.5) + 0.025 * math.cos(3 * angle - 0.8)


def pond_point(angle, distance):
    r = pond_outline(angle) * distance
    x, y = POND_CENTER
    rx, ry = POND_RADII
    return x + rx * r * math.cos(angle), y + ry * r * math.sin(angle)


def pond_distance(x, y):
    u = (x - POND_CENTER[0]) / POND_RADII[0]
    v = (y - POND_CENTER[1]) / POND_RADII[1]
    return math.hypot(u, v) / pond_outline(math.atan2(v, u))


def terrain_height(x, y):
    h = 0.12 + 0.09 * math.sin(x * 0.55 + 0.6) * math.cos(y * 0.5 - 0.2)
    h += 0.5 * math.exp(-((x + 2.5) ** 2 + (y - 2.5) ** 2) / 6.5)
    h += 0.26 * math.exp(-((x - 3.3) ** 2 + (y - 1.6) ** 2) / 4.5)
    h += 0.07 * (fbm(x * 0.9 + 7, y * 0.9 + 3, 0.5) - 0.5)
    d = pond_distance(x, y)
    if d >= 1.24:
        return h
    # 水线在 d=1，浅滩向池底缓降。水网格略伸进岸下，把接缝藏在地形内。
    bed = WATER_Z + 0.14 * (d - 1) - 0.31 * (1 - smoothstep(0.40, 1.0, d))
    return bed + (h - bed) * smoothstep(1.0, 1.24, d)


def rock_bedding(x, y, z):
    """岛底与背脊共用的斜向层理，让岩层沿同一个方向贯穿交界。"""
    warp = fbm(x * 0.48 + 2, y * 0.48, z * 0.65 + 7)
    return 0.5 + 0.5 * math.sin(z * 4.6 + x * 0.56 - y * 0.43 + 0.85 * (warp - 0.5))


def build_island():
    rnd = random.Random(20261219)
    objs = []
    markers = []

    # ── top surface ──
    moss_dark, moss_mid, moss_light = srgb('#476c46'), srgb('#759859'), srgb('#b1be76')
    turf_cool, turf_warm = srgb('#5b815d'), srgb('#a3ad67')
    sand = srgb('#e4c69e')
    terrain = MB()
    seg, rings = 120, 40
    verts, cols = [], []

    plaza_paths = [
        [(-4.35, -2.55), (-3.45, -2.1), (-2.55, -1.85), (-1.75, -1.35), (-0.90, -0.73), (-0.35, -0.04), (-0.51, 0.64), (-1.12, 0.99), (-1.96, 0.87)],
        [(0.39, -0.30), (0.29, -0.63)],
        [(3.92, -0.69), (4.20, -0.21), (4.57, -0.19), (4.94, -0.17)],
        # 篱笆外的短路仍留作可布置的草地，不把四周铺满。
        [(-4.35, -2.55), (-4.98, -2.28), (-5.43, -1.55)],
    ]

    def terrain_color(x, y, s):
        # 三种草色在软边上交织；疏草留在庭院中央，湿岸与外围长成较深的草毯。
        meadow = fbm(x * 0.49 + 2.6, y * 0.55 + 1.7, 0.3)
        grain = fbm(x * 3.6 + 6, y * 4.1, 3.2)
        sun = math.exp(-((x + 0.95) ** 2 * 0.10 + (y + 0.45) ** 2 * 0.12))
        shore = 1 - smoothstep(1.2, 1.72, pond_distance(x, y))
        col = mix(turf_cool, turf_warm, smoothstep(0.30, 0.70, meadow + sun * 0.10 - shore * 0.10))
        col = mix(mix(moss_mid, moss_light, sun * 0.30), col, 0.58)
        col = tuple(c * (0.91 + 0.18 * smoothstep(0.26, 0.72, grain)) for c in col)
        col = mix(col, moss_dark, smoothstep(0.72, 1.0, s) * 0.28)
        col = mix(col, sand, smoothstep(1.17, 0.93, pond_distance(x, y)))
        return mix(col, moss_dark, smoothstep(0.955, 1.0, s) * 0.26)

    # centre + rings
    verts.append(Vector((0, 0, terrain_height(0, 0))))
    cols.append(terrain_color(0, 0, 0))
    ring_start = []
    for i in range(1, rings + 1):
        s = i / rings
        ring_start.append(len(verts))
        for k in range(seg):
            a = (k / seg) * math.tau
            r = boundary_radius(a) * s
            x, y = r * math.cos(a), r * math.sin(a)
            z = terrain_height(x, y)
            if s > 0.9:
                z -= 0.12 * ((s - 0.9) / 0.1) ** 2
            verts.append(Vector((x, y, z)))
            cols.append(terrain_color(x, y, s))
    tfaces = []
    for k in range(seg):
        tfaces.append((0, ring_start[0] + k, ring_start[0] + (k + 1) % seg))
    for i in range(rings - 1):
        A, B = ring_start[i], ring_start[i + 1]
        for k in range(seg):
            tfaces.append((A + k, B + k, B + (k + 1) % seg, A + (k + 1) % seg))
    # 草皮在岛沿连续向下翻卷，再与第一道岩层交接。
    for j, (radius, depth) in enumerate([(1.012, 0.065), (1.006, 0.15), (0.988, 0.213)]):
        row = []
        for k in range(seg):
            a = k / seg * math.tau
            r = boundary_radius(a)
            x, y = r * math.cos(a), r * math.sin(a)
            row.append(Vector((x * radius, y * radius, terrain_height(x, y) - 0.12 - depth)))
        start = len(verts) - seg
        end = start + seg
        for k in range(seg):
            k_next = (k + 1) % seg
            tfaces.append((start + k, end + k, end + k_next, start + k_next))
        verts.extend(row)
        cols.extend([mix(moss_mid, moss_dark, 0.36 + 0.15 * j)] * seg)
    terrain.add(verts, tfaces, colors=cols)
    terrain_obj = terrain.to_object('Terrain', 'Terrain', recalc=False, uv_scale=0.55)

    # ── underside rock ──
    # 岛底的错层从浅石灰过渡到蓝灰，几组宽石面折向鲲鹏背脊。
    rock_a, rock_b, rock_c, rock_warm = srgb('#879696'), srgb('#5b7077'), srgb('#344a5c'), srgb('#ac9c88')
    under = MB()
    urings = 48
    uverts, ucols = [], []
    u_ring_start = []

    def bedding_cut(a, s):
        # 三层错开的断面。收进岩壁后再回到坡面，形成可见的薄石沿。
        lift, seam = 0.0, 0.0
        taper = 0.45 + 0.55 * smoothstep(-0.4, 0.5, math.sin(a * 4.0 + s * 7))
        for i, center in enumerate((0.155, 0.325, 0.51)):
            depth = center + 0.042 * math.sin(a * 3 + i * 1.4) + 0.024 * math.sin(a * 7 - i)
            d = s - depth
            crest = smoothstep(-0.08, -0.029, d) * (1 - smoothstep(-0.029, 0.014, d))
            fissure = smoothstep(-0.029, 0.006, d) * (1 - smoothstep(0.006, 0.054, d))
            lift += (0.23 * crest - 0.13 * fissure) * taper
            seam += fissure * taper
        return lift, seam

    def under_xy(a, s_):
        wob = 1 + 0.17 * math.sin(3 * a + s_ * 4.2) + 0.11 * math.sin(5 * a - s_ * 7) + 0.06 * math.sin(9 * a + s_ * 3) + 0.05 * math.sin(4 * a + s_ * 9)
        wob += 0.14 * math.sin(2 * a + 1.0) * smoothstep(0.08, 0.45, s_)
        rim = boundary_radius(a)
        base_r = rim * (1 - 0.93 * (s_ ** 1.55)) * wob
        base_r = max(0.05, base_r + 0.3 * (fbm(math.cos(a) * 2.4 + s_ * 3, math.sin(a) * 2.4, s_ * 4 + 1) - 0.5) * min(1.0, 0.25 + s_))
        # 棱角：沿方位与深度变化的中高频起伏
        crag = fbm(math.cos(a) * 3.2 + s_ * 5, math.sin(a) * 3.2, s_ * 6 + 2)
        base_r += 0.26 * (crag - 0.5) * smoothstep(0.03, 0.25, s_)
        # 不对称：整体往 -x / +y 偏一点，尖端不在正中间
        cx = -0.36 * (s_ ** 1.5)
        cy = 0.2 * (s_ ** 1.6)
        seam = smoothstep(0.0, 0.23, s_)
        base_r = rim * 0.988 * (1 - seam) + base_r * seam
        bedding = rock_bedding(base_r * math.cos(a), base_r * math.sin(a), -2.4 * s_)
        facets = abs(math.cos(5 * (a + 0.08 * s_))) ** 1.4
        step = smoothstep(0.38, 0.63, bedding) - 0.5
        ledge, _ = bedding_cut(a, s_)
        base_r += ledge + (0.21 * step + 0.27 * (facets - 0.34)) * smoothstep(0.0, 0.075, s_) * (1 - smoothstep(0.46, 0.86, s_))
        return cx + base_r * math.cos(a), cy + base_r * math.sin(a)

    def under_z(a, s_, x, y):
        rim = boundary_radius(a) * 0.988
        surface_r = rim / 0.988
        surface = terrain_height(surface_r * math.cos(a), surface_r * math.sin(a)) - 0.303
        z = -0.02 - 2.4 * (s_ ** 1.05) + (surface + 0.02) * (1 - smoothstep(0.0, 0.38, s_))
        z += 0.44 * (fbm(math.cos(a) * 1.6, math.sin(a) * 1.6 + 2, s_ * 5) - 0.5) * smoothstep(0.04, 0.35, s_)
        z += 0.16 * (fbm(x * 1.6 + 3, y * 1.6, s_ * 4.5) - 0.5) * smoothstep(0.1, 0.5, s_)
        return z

    for j in range(urings + 1):
        s_ = j / urings
        u_ring_start.append(len(uverts))
        for k in range(seg):
            a = (k / seg) * math.tau
            x, y = under_xy(a, s_)
            z = under_z(a, s_, x, y)
            uverts.append(Vector((x, y, z)))
            strata = rock_bedding(x, y, z)
            ledge, seam = bedding_cut(a, s_)
            col = mix(rock_b, rock_a, 0.15 + smoothstep(0.29, 0.72, strata) * 0.32 + 1.1 * max(0, ledge))
            col = mix(col, rock_c, seam * 0.45)
            col = mix(col, rock_warm, (1 - smoothstep(0.0, 0.14, s_)) * 0.32)
            # 草皮下仍是浅石，低处的岩面提前转为蓝灰，接到鲲鹏背甲的半色调。
            ucols.append(mix(col, rock_c, smoothstep(0.22, 0.72, s_) * 0.82))
    ufaces = []
    for j in range(urings):
        A, B = u_ring_start[j], u_ring_start[j + 1]
        for k in range(seg):
            ufaces.append((A + k, A + (k + 1) % seg, B + (k + 1) % seg, B + k))
    tip = len(uverts)
    uverts.append(Vector((-0.42, 0.26, -2.78)))
    ucols.append(rock_c)
    A = u_ring_start[-1]
    for k in range(seg):
        ufaces.append((A + k, A + (k + 1) % seg, tip))
    under.add(uverts, ufaces, colors=ucols)

    # ── builders shared by many props ──
    bark_b = MB()
    pine_b = MB()
    round_b = MB()
    bush_b = MB()
    grass_b = MB()
    flowers_b = MB()
    stone_b = MB()
    wood_b = MB()
    roof_b = MB()
    plaster_b = MB()
    window_b = MB()
    lantern_glow_b = MB()
    metal_b = MB()
    mushroom_b = MB()
    water_b = MB()

    bark_base, bark_dark = srgb('#5e4636'), srgb('#3d2e25')
    stone_light, stone_mid, stone_dark = srgb('#c2beb2'), srgb('#9a978e'), srgb('#6f6c66')
    wood_light, wood_mid, wood_dark = srgb('#b4834f'), srgb('#8a5c37'), srgb('#5f3e28')
    roof_red, roof_deep = srgb('#b76045'), srgb('#713c36')

    def add_bark(points, radii, sides=8):
        tv, tf = tube_mesh(points, radii, sides=sides)
        cols = []
        for p in tv:
            n = fbm(p.x * 4, p.y * 4, p.z * 4)
            cols.append(mix(bark_dark, bark_base, 0.3 + 0.6 * n))
        bark_b.add(tv, tf, colors=cols)

    def add_stone_blob(cx, cy, cz, sx, sy, sz, seed, rot=0.0, mossy=0.25, tone=0.5, flatten=0.35):
        sv, sf = ico_mesh(3 if max(sx, sy, sz) >= 0.22 else 2)
        cols = []
        out = []
        warm_stone = srgb('#b3a289')
        cool_stone = srgb('#8e97a0')
        for p in sv:
            n = fbm(p.x * 2.0 + seed, p.y * 2.0 + seed * 2, p.z * 2.0)
            n2 = fbm(p.x * 4.6 + seed * 1.7, p.y * 4.6, p.z * 4.6)
            # 大起伏 + 中频挤压：石头有棱角，不像汤圆
            fac = 1 + 0.30 * (n - 0.5) + 0.14 * (n2 - 0.5)
            q = Vector((p.x * fac, p.y * fac, p.z * fac))
            if flatten > 0 and q.z < -0.25:
                q.z = -0.25 + (q.z + 0.25) * flatten
            q = Vector((q.x * sx, q.y * sy, q.z * sz))
            out.append(q)
            lift = clamp(0.4 + 0.34 * (p.z * 0.5 + 0.5) + 0.26 * (n - 0.5) + 0.12 * (n2 - 0.5))
            base = mix(stone_dark, stone_light, lift)
            if tone > 0.5:
                base = mix(base, warm_stone, (tone - 0.5) * 1.1)
            elif tone < 0.5:
                base = mix(base, cool_stone, (0.5 - tone) * 1.0)
            sp = _hash3(p.x * 37 + seed, p.y * 41, p.z * 43)
            if sp < 0.12:
                base = mix(base, stone_dark, 0.35)
            elif sp > 0.9:
                base = mix(base, stone_light, 0.35)
            if mossy > 0 and p.z > 0.3:
                m = fbm(p.x * 3.6 + seed, p.y * 3.6, 2.0) + 0.28 * (p.z - 0.5)
                if m > 0.52:
                    base = mix(base, mix(moss_mid, moss_light, 0.25 + 0.3 * n2), min(1.0, (m - 0.52) * 3.2) * mossy)
            cols.append(base)
        stone_b.add(out, sf, colors=cols, matrix=M((cx, cy, cz), rot=(0, 0, rot)))

    # ── trees ──
    def add_pine(x, y, height, radius, tiers, seed):
        base_z = terrain_height(x, y) - 0.05
        # trunk
        add_bark(
            [(x, y, base_z), (x + 0.03, y + 0.02, base_z + height * 0.25), (x, y, base_z + height * 0.6)],
            [0.15 * radius / 1.0 + 0.05, 0.11 * radius + 0.035, 0.06 * radius + 0.02],
            sides=9,
        )
        sides = 46
        rows = 8
        for k in range(tiers):
            f = k / max(1, tiers - 1)
            z_apex = base_z + height * (0.26 + 0.68 * f)
            tier_r = radius * (1 - 0.74 * f) * (1.04 if k == 0 else 1.0)
            tier_h = height * (0.34 - 0.06 * f)
            lobes = 8 + (k % 2)
            phase = seed + k * 1.9
            twist = k * 0.63 + seed
            cverts, ccols = [], []
            rim_pts = []
            for m in range(rows + 1):
                s_ = 1 - m / rows  # 1 at rim (bottom) → 0 at apex
                if m == rows:
                    cverts.append(Vector((0, 0, z_apex)))
                    ccols.append(shade(0.58))
                    continue
                for sidx in range(sides):
                    a = (sidx / sides) * math.tau + twist
                    # 一圈下垂的小枝：半径随角度起伏，枝梢垂得更低，不是一片规整的锥面
                    lobe = 0.5 + 0.5 * math.sin(a * lobes + phase)
                    lobe2 = 0.5 + 0.5 * math.sin(a * (lobes * 2) + phase * 1.7)
                    scallop = 0.62 * lobe + 0.38 * lobe2
                    rr = tier_r * (s_ ** 0.78) * (1 + 0.10 * (scallop - 0.5) * s_ + 0.04 * math.sin(a * 11 + seed))
                    zz = z_apex - tier_h * (s_ ** 1.04) - tier_h * 0.16 * lobe * (s_ ** 2.0) + 0.03 * tier_h * (lobe2 - 0.5) * s_
                    cverts.append(Vector((rr * math.cos(a), rr * math.sin(a), zz)))
                    n = fbm(math.cos(a) * 2.4 + seed, math.sin(a) * 2.4, k * 1.3 + s_ * 2)
                    light = 0.54 + 0.34 * s_ + 0.2 * lobe * s_ + 0.2 * (n - 0.5) + 0.08 * (1 - f)
                    ccols.append(shade(light, warm=0.25 + 0.1 * (1 - s_)))
                    if m == 0:
                        rim_pts.append((rr * math.cos(a), rr * math.sin(a), zz, light))
            cfaces = []
            pole = len(cverts) - 1
            first_ring = len(cverts) - 1 - sides
            for sidx in range(sides):
                cfaces.append((pole, first_ring + (sidx + 1) % sides, first_ring + sidx))
            for m in range(rows - 1):
                A = m * sides
                B = (m + 1) * sides
                for sidx in range(sides):
                    cfaces.append((A + sidx, A + (sidx + 1) % sides, B + (sidx + 1) % sides, B + sidx))
            # 裙边往里折回一圈做厚度：侧看像垂下来的针叶枝，不再是一片薄纸
            lip0 = len(cverts)
            for (rx, ry, rz, rl) in rim_pts:
                cverts.append(Vector((rx * 0.8, ry * 0.8, rz - tier_h * 0.1)))
                ccols.append(shade(max(0.34, rl * 0.6), warm=0.08))
            for sidx in range(sides):
                cfaces.append((sidx, (sidx + 1) % sides, lip0 + (sidx + 1) % sides, lip0 + sidx))
            pine_b.add(cverts, cfaces, colors=ccols, matrix=Matrix.Translation((x, y, 0)))

    add_pine(-4.5, 3.35, 3.5, 0.95, 5, 1.3)
    add_pine(2.75, 3.55, 3.0, 0.8, 5, 2.7)
    # 前面歪左的那棵小冷杉去掉了：院子里留两棵松做背景，主角是草地上要养大的那棵树。

    def add_round_tree(x, y, height, canopy_r, seed):
        base_z = terrain_height(x, y) - 0.05
        # trunk with a bend and two branches
        trunk = [(x, y, base_z), (x + 0.06, y + 0.04, base_z + height * 0.3), (x - 0.05, y + 0.1, base_z + height * 0.55)]
        add_bark(trunk, [0.16, 0.12, 0.09], sides=10)
        add_bark([trunk[2], Vector((x + 0.35, y + 0.12, base_z + height * 0.68))], [0.075, 0.04], sides=8)
        add_bark([trunk[2], Vector((x - 0.3, y - 0.06, base_z + height * 0.7))], [0.07, 0.04], sides=8)
        blobs = [
            (0.0, 0.08, 0.78, 1.0),
            (0.5, 0.05, 0.7, 0.75),
            (-0.48, 0.02, 0.72, 0.72),
            (0.12, 0.42, 0.8, 0.7),
            (0.05, -0.32, 0.7, 0.66),
            (0.34, -0.18, 0.9, 0.55),
            (-0.28, 0.3, 0.92, 0.52),
        ]
        for i, (ox, oy, oz, rr) in enumerate(blobs):
            sv, sf = ico_mesh(2)
            outv, cols = [], []
            rad = canopy_r * rr
            for p in sv:
                n = fbm(p.x * 2.3 + seed + i, p.y * 2.3, p.z * 2.3 + i * 0.7)
                n2 = fbm(p.x * 5.1 + i, p.y * 5.1 + seed, p.z * 5.1)
                q = p * (1 + 0.24 * (n - 0.5) + 0.07 * (n2 - 0.5))
                outv.append(q * rad)
                t = clamp(0.42 + 0.38 * p.z + 0.3 * (n - 0.5) + 0.12 * (n2 - 0.5))
                cols.append(shade(0.58 + 0.5 * t, warm=0.2))
            round_b.add(outv, sf, colors=cols, matrix=Matrix.Translation((x + ox, y + oy, base_z + height * oz)))
            # shade darker underside: multiply lower verts
        # shadowed underside cap
        return

    # 圆冠大树的位置留给网页里那棵可以浇水、施肥、慢慢养大的树（见 yard.ts 的 TREE_SPOT）。
    # add_round_tree(3.55, 0.72, 3.1, 1.08, 4.2)

    def add_bush(x, y, r, seed):
        base_z = terrain_height(x, y)
        # 一丛灌木由七八团高低错落的叶团挤在一起，外面再缀一圈小叶簇；底暗顶亮，不是光滑的绿球。
        lumps = [
            (0.0, 0.0, 0.5, 0.86),
            (0.5, 0.16, 0.4, 0.62),
            (-0.48, 0.24, 0.4, 0.6),
            (0.04, -0.5, 0.36, 0.58),
            (0.1, 0.46, 0.42, 0.56),
            (0.28, 0.3, 0.78, 0.5),
            (-0.26, -0.22, 0.68, 0.52),
        ]
        ca, sa = math.cos(seed * 1.7), math.sin(seed * 1.7)
        for i, (bx, by, bz, br) in enumerate(lumps):
            ox = (bx * ca - by * sa) * r
            oy = (bx * sa + by * ca) * r
            sv, sf = ico_mesh(3)
            outv, cols = [], []
            for p in sv:
                n = fbm(p.x * 2.7 + seed + i * 0.6, p.y * 2.7, p.z * 2.7)
                n2 = fbm(p.x * 5.6 + i, p.y * 5.6 + seed, p.z * 5.6)
                n3 = fbm(p.x * 9.5 + i * 2, p.y * 9.5, p.z * 9.5 + seed)
                n4 = fbm(p.x * 17 + i, p.y * 17, p.z * 17 + seed)
                q = p * (1 + 0.34 * (n - 0.5) + 0.2 * (n2 - 0.5) + 0.11 * (n3 - 0.5) + 0.05 * (n4 - 0.5)) * r * br
                outv.append(q)
                t = clamp(0.4 + 0.42 * p.z + 0.3 * (n - 0.5) + 0.18 * (n2 - 0.5) + 0.08 * (n3 - 0.5))
                cols.append(shade(0.48 + 0.6 * t, warm=0.2 * t))
            bush_b.add(outv, sf, colors=cols, matrix=Matrix.Translation((x + ox, y + oy, base_z + r * bz)))
        for k in range(9):
            a = k * 2.399 + seed * 1.3
            el = 0.15 + 0.75 * ((k * 0.37 + seed * 0.1) % 1)
            rr = r * (0.68 + 0.12 * math.sin(k * 1.7 + seed))
            lx = x + math.cos(a) * rr * math.cos(el * 1.1)
            ly = y + math.sin(a) * rr * math.cos(el * 1.1)
            lz = base_z + r * (0.45 + 0.48 * math.sin(el * 1.45))
            lr = r * (0.2 + 0.11 * ((k * 0.61) % 1))
            sv, sf = ico_mesh(1)
            n = fbm(lx * 3 + seed, ly * 3, lz * 3)
            bush_b.add(sv, sf, colors=[shade(0.78 + 0.3 * n + 0.16 * el, warm=0.2) for _ in sv], matrix=M((lx, ly, lz), rot=(0, 0, a), scale=(lr, lr * 0.92, lr * 0.7)))

    add_bush(-3.25, 0.95, 0.5, 1.1)
    # 给育苗桌右侧留出位置，不让枝条穿过台面。
    add_bush(-3.64, -0.51, 0.29, 2.3)
    add_bush(2.86, 2.36, 0.42, 3.1)
    add_bush(1.15, -3.25, 0.45, 4.4)
    add_bush(-0.55, 3.2, 0.55, 5.2)
    add_bush(4.68, -2.22, 0.4, 6.3)

    # 岛底垂下来的树根：粗细不一、带分叉，长短错落
    for i in range(8):
        a = 0.55 + i * 0.82
        r0 = boundary_radius(a) * (0.58 + 0.14 * math.sin(i * 1.7))
        x0, y0 = r0 * math.cos(a), r0 * math.sin(a)
        # 鲸背就在下面：树根只垂一小截，不拖到鲸身上
        top_z = -0.12 - 0.05 * (i % 2)
        step = 0.15 + 0.045 * (i % 3)
        pts = [Vector((x0, y0, top_z))]
        for j in range(1, 6):
            pts.append(Vector((x0 + 0.11 * math.sin(j * 1.1 + i), y0 + 0.09 * math.cos(j * 1.3 + i * 0.7), top_z - j * step)))
        add_bark(pts, [0.065, 0.056, 0.045, 0.034, 0.022, 0.01], sides=6)
        if i % 2 == 0:
            b0 = pts[2]
            br = [b0, b0 + Vector((0.13 * math.cos(i), 0.13 * math.sin(i), -0.16)), b0 + Vector((0.24 * math.cos(i), 0.24 * math.sin(i), -0.34))]
            add_bark(br, [0.034, 0.022, 0.01], sides=5)

    # ── pond water + koi ──
    wx, wy = POND_CENTER
    wv, wc = [], []
    w_seg, w_rings = 64, 6
    wv.append(Vector((wx, wy, WATER_Z)))
    wc.append((1, 1, 1))
    w_rs = []
    for i in range(1, w_rings + 1):
        s = i / w_rings
        w_rs.append(len(wv))
        for k in range(w_seg):
            a = (k / w_seg) * math.tau
            wv.append(Vector((*pond_point(a, 1.07 * s), WATER_Z)))
            wc.append((1, 1, 1))
    wf = []
    for k in range(w_seg):
        wf.append((0, w_rs[0] + k, w_rs[0] + (k + 1) % w_seg))
    for i in range(w_rings - 1):
        A, B = w_rs[i], w_rs[i + 1]
        for k in range(w_seg):
            wf.append((A + k, B + k, B + (k + 1) % w_seg, A + (k + 1) % w_seg))
    water_b.add(wv, wf, colors=wc)

    koi_objs = []
    # 两条锦鲤：奶白身子 + 橘红花斑（红白锦鲤），身子按截面一站站收放——吻端圆、肩背宽、
    # 尾柄细细收住；带分叉的尾鳍、背鳍、胸鳍、腹鳍和一对带高光的小眼睛。
    spot_cols = [srgb('#f08a3a'), srgb('#e75a33'), srgb('#e0793a'), srgb('#f5a64a')]
    koi_specs = [
        {
            'base': srgb('#fff4e6'),
            'belly': srgb('#fffbf4'),
            'tail': srgb('#e8622f'),
            'fin': srgb('#ffd9b8'),
            # (沿身长的中心 x、绕身的方位角、x 半径、角半径、花斑颜色)
            'spots': [
                (0.186, 0.05, 0.054, 0.95, 0),    # 头顶一顶红帽
                (0.038, 0.28, 0.072, 0.85, 1),    # 肩背一块，略偏一侧
                (-0.152, -0.18, 0.052, 0.95, 2),  # 尾柄前一小块
            ],
        },
        {
            'base': srgb('#fff6ec'),
            'belly': srgb('#fffcf6'),
            'tail': srgb('#ee7a35'),
            'fin': srgb('#ffe2c6'),
            'spots': [
                (0.060, -0.18, 0.076, 0.98, 1),   # 背上一大块鞍状红斑
                (0.206, 0.32, 0.030, 0.72, 0),    # 鼻尖一点
                (-0.165, 0.12, 0.048, 1.02, 2),   # 尾柄一圈
                (-0.045, 1.95, 0.030, 0.46, 3),   # 侧身一粒小金点
            ],
        },
    ]

    # 身子从吻端到尾柄的截面：x 位置、半宽、半高、中线高度（微微拱背）。
    koi_prof = [
        (0.236, 0.020, 0.026, 0.005),
        (0.214, 0.038, 0.050, 0.007),
        (0.180, 0.054, 0.069, 0.009),
        (0.135, 0.062, 0.081, 0.010),
        (0.080, 0.066, 0.087, 0.010),
        (0.020, 0.065, 0.087, 0.010),
        (-0.040, 0.057, 0.078, 0.008),
        (-0.095, 0.044, 0.062, 0.003),
        (-0.145, 0.031, 0.044, -0.002),
        (-0.185, 0.022, 0.032, -0.004),
        (-0.216, 0.014, 0.022, -0.004),
    ]

    def koi_top(x):
        for i in range(len(koi_prof) - 1):
            x0, _, h0, zc0 = koi_prof[i]
            x1, _, h1, zc1 = koi_prof[i + 1]
            if x1 <= x <= x0:
                t = (x0 - x) / max(1e-6, x0 - x1)
                return (zc0 + t * (zc1 - zc0)) + (h0 + t * (h1 - h0))
        return koi_prof[-1][3] + koi_prof[-1][2]

    for idx, spec in enumerate(koi_specs):
        kv, kf, kc = [], [], []
        seg = 20

        def spot_mix(x, y, z, zc, hh):
            # 花斑只在背上和侧面：按 (身长, 方位角) 的一团椭圆判定，边界带一点起伏，不贴到肚皮。
            if hh <= 1e-5:
                return spec['base']
            ang = math.atan2(y, z - zc)
            hn = (z - zc) / hh
            col = mix(spec['base'], spec['belly'], smoothstep(0.05, -0.7, hn) * 0.9)
            if hn < -0.45:
                return col
            top_mask = smoothstep(-0.5, -0.1, hn)
            for si, (sx, sphi, srx, srphi, ci) in enumerate(spec['spots']):
                da = math.atan2(math.sin(ang - sphi), math.cos(ang - sphi)) / srphi
                dxn = (x - sx) / srx
                wob = 0.18 * math.sin(x * 21.0 + si * 2.3 + ang * 1.5) + 0.08 * math.sin(x * 47.0 - ang * 3.0 + si)
                d = dxn * dxn + da * da + wob
                if d < 1.0:
                    col = mix(col, spot_cols[ci], top_mask * smoothstep(1.02, 0.86, d))
            return col

        rings = []
        for (x, hw, hh, zc) in koi_prof:
            ring = []
            for k in range(seg):
                a = (k / seg) * math.tau
                y = hw * math.sin(a)
                z = zc + hh * math.cos(a)
                ring.append(len(kv))
                kv.append(Vector((x, y, z)))
                kc.append(spot_mix(x, y, z, zc, hh))
            rings.append(ring)
        # 吻端与尾柄的封口
        nose = len(kv)
        kv.append(Vector((0.246, 0.0, 0.005)))
        kc.append(spec['base'])
        tail_cap = len(kv)
        kv.append(Vector((-0.224, 0.0, -0.004)))
        kc.append(spot_cols[0])
        for k in range(seg):
            kf.append((nose, rings[0][(k + 1) % seg], rings[0][k]))
            kf.append((tail_cap, rings[-1][k], rings[-1][(k + 1) % seg]))
        for i in range(len(rings) - 1):
            A, B = rings[i], rings[i + 1]
            for k in range(seg):
                kf.append((A[k], A[(k + 1) % seg], B[(k + 1) % seg], B[k]))

        # 分叉的尾鳍：两片圆润的叶瓣向后展开、中间留一道浅缺口，越靠边缘颜色越淡。
        tail_root_col = spec['tail']
        tail_edge_col = mix(spec['tail'], spec['base'], 0.24)
        tb = len(kv)
        kv.append(Vector((-0.19, 0.0, 0.0)))
        kc.append(tail_root_col)
        tail_edge = [
            (-0.195, 0.014, 0.001),
            (-0.235, 0.052, 0.005),
            (-0.295, 0.088, 0.009),
            (-0.360, 0.104, 0.012),
            (-0.340, 0.058, 0.008),
            (-0.305, 0.024, 0.004),
            (-0.282, 0.000, 0.000),
            (-0.305, -0.024, 0.004),
            (-0.340, -0.058, 0.008),
            (-0.360, -0.104, 0.012),
            (-0.295, -0.088, 0.009),
            (-0.235, -0.052, 0.005),
            (-0.195, -0.014, 0.001),
        ]
        eidx = []
        for (ex, ey, ez) in tail_edge:
            eidx.append(len(kv))
            kv.append(Vector((ex, ey, ez)))
            t = min(1.0, abs(ey) / 0.104) * (0.35 + 0.65 * min(1.0, abs(ex + 0.19) / 0.17))
            kc.append(mix(tail_root_col, tail_edge_col, 0.15 + 0.85 * t))
        for i in range(len(eidx) - 1):
            kf.append((tb, eidx[i], eidx[i + 1]))

        # 背鳍：背上立起的一小片帆，前高后低。
        dorsal = [
            (0.094, 0.052, 0.118),
            (0.046, 0.004, 0.150),
            (-0.010, -0.055, 0.138),
            (-0.060, -0.105, 0.090),
        ]
        db = len(kv)
        for (xb, xt, zt) in dorsal:
            kv.append(Vector((xb, 0.0, koi_top(xb) - 0.008)))
            kc.append(mix(spec['base'], spot_cols[0], 0.18))
            kv.append(Vector((xt, 0.0, zt)))
            kc.append(spot_cols[0] if idx == 0 else spot_cols[1])
        for i in range(len(dorsal) - 1):
            a0, a1 = db + i * 2, db + i * 2 + 1
            b0, b1 = db + (i + 1) * 2, db + (i + 1) * 2 + 1
            kf.append((a0, b0, b1, a1))

        # 胸鳍：两侧各一片向后下方张开的圆鳍；腹鳍再小一号，贴在肚子后段。
        fin_root_col = spec['fin']
        fin_edge_col = mix(spec['fin'], spot_cols[0], 0.45)
        for side in (1, -1):
            fb = len(kv)
            for (px, py, pz, pc) in [
                (0.112, side * 0.049, 0.004, fin_root_col),
                (0.080, side * 0.112, -0.012, fin_edge_col),
                (-0.005, side * 0.126, -0.026, fin_edge_col),
                (0.040, side * 0.051, -0.002, fin_root_col),
            ]:
                kv.append(Vector((px, py, pz)))
                kc.append(pc)
            kf.append((fb, fb + 1, fb + 2))
            kf.append((fb, fb + 2, fb + 3))
            pb = len(kv)
            for (px, py, pz, pc) in [
                (-0.034, side * 0.040, -0.050, fin_root_col),
                (-0.062, side * 0.086, -0.082, fin_edge_col),
                (-0.112, side * 0.078, -0.094, fin_edge_col),
                (-0.092, side * 0.030, -0.046, fin_root_col),
            ]:
                kv.append(Vector((px, py, pz)))
                kc.append(pc)
            kf.append((pb, pb + 1, pb + 2))
            kf.append((pb, pb + 2, pb + 3))

        # 眼睛：贴在头两侧，深色眼珠上点一小粒高光。
        ev, ef = ico_mesh(1)
        eye_col = srgb('#2a2320')
        glint_col = srgb('#ffffff')
        for side in (1, -1):
            eb = len(kv)
            for ep in ev:
                kv.append(Vector((0.170 + ep.x * 0.013, side * (0.0505 + ep.y * 0.010), 0.016 + ep.z * 0.013)))
                kc.append(eye_col)
            kf.extend([tuple(eb + i for i in f) for f in ef])
            gv, gf = ico_mesh(0)
            gb = len(kv)
            for gp in gv:
                kv.append(Vector((0.175 + gp.x * 0.0042, side * (0.0595 + gp.y * 0.003), 0.021 + gp.z * 0.0042)))
                kc.append(glint_col)
            kf.extend([tuple(gb + i for i in f) for f in gf])

        kmb = MB()
        kmb.add(kv, kf, colors=kc)
        koi_objs.append(kmb.to_object('KoiA' if idx == 0 else 'KoiB', 'Koi', pivot=(0, 0, 0)))

    # pond rim stones
    rim_n = 15
    for i in range(rim_n):
        a = (i / rim_n) * math.tau + 0.22
        # leave gaps where the bridge crosses (north) and the stepping path touches
        if abs(math.atan2(math.sin(a - 1.6), math.cos(a - 1.6))) < 0.5:
            continue
        x, y = pond_point(a, 1.085 + 0.025 * math.sin(i * 2.3))
        size = 0.15 + 0.14 * rnd.random()
        add_stone_blob(x, y, terrain_height(x, y) + size * 0.2, size * (1.05 + 0.35 * rnd.random()), size * (0.82 + 0.2 * rnd.random()), size * (0.6 + 0.2 * rnd.random()), i * 1.7, rot=rnd.random() * 3, mossy=0.22 + 0.3 * rnd.random(), tone=rnd.random())
        if rnd.random() < 0.55:
            px2, py2 = x + 0.17 * math.cos(a + 0.9), y + 0.17 * math.sin(a + 0.9)
            add_stone_blob(px2, py2, terrain_height(px2, py2) + 0.04, 0.1 + 0.04 * rnd.random(), 0.09, 0.07, i * 2.9 + 1, rot=rnd.random() * 3, mossy=0.1, tone=rnd.random())

    # boulders
    add_stone_blob(-3.94, 1.20, terrain_height(-3.94, 1.20) + 0.21, 0.46, 0.39, 0.36, 8.3, rot=0.6, mossy=0.35, tone=0.42)
    add_stone_blob(4.27, -2.03, terrain_height(4.27, -2.03) + 0.17, 0.42, 0.36, 0.32, 9.1, rot=1.3, mossy=0.3, tone=0.62)
    add_stone_blob(0.3, -3.55, terrain_height(0.3, -3.55) + 0.15, 0.36, 0.3, 0.28, 10.4, rot=2.2, mossy=0.35, tone=0.35)
    add_stone_blob(-1.15, -1.55, terrain_height(-1.15, -1.55) + 0.02, 0.55, 0.48, 0.14, 11.2, rot=0.2, mossy=0.5)

    # 沿小屋、信箱与池塘铺三条砌砖步道，留一道窄灰缝。
    path_grout = srgb('#a68d75')
    path_tile = [srgb(c) for c in ('#ded0b5', '#d6c2a9', '#e4d3b9', '#d9c7b3', '#d2bfa7')]
    for lane, points in enumerate(plaza_paths):
        centers = [Vector((*points[0], 0))]
        for a, b in zip(points, points[1:]):
            count = max(1, round(math.dist(a, b) / 0.21))
            for i in range(1, count + 1):
                centers.append(Vector((*a, 0)).lerp(Vector((*b, 0)), i / count))
        offsets = []
        for i in range(len(centers)):
            advance = (centers[min(i + 1, len(centers) - 1)] - centers[max(0, i - 1)]).normalized()
            offsets.append(Vector((-advance.y, advance.x, 0)))
        width = 0.75 if lane == 0 else 0.54

        def path_edge(row, lateral, lift):
            a = min(len(centers) - 2, int(row))
            point = (centers[a] + offsets[a] * lateral).lerp(centers[a + 1] + offsets[a + 1] * lateral, row - a)
            point.z = terrain_height(point.x, point.y) + lift
            return point

        def path_quad(row_a, row_b, left, right, lift):
            return [path_edge(row_a, left, lift), path_edge(row_a, right, lift),
                    path_edge(row_b, right, lift), path_edge(row_b, left, lift)]

        for i in range(len(centers) - 1):
            stone_b.add(path_quad(i, i + 1, -width * 0.5, width * 0.5, 0.022), [(0, 1, 2, 3)], color=path_grout)
            for j in range(3):
                left = width * (j / 3 - 0.5)
                right = left + width / 3
                shift = 0.11 * (-1 if j == 1 else 1)
                start = max(0, i + shift + 0.023)
                end = min(len(centers) - 1, i + 1 + shift - 0.023)
                corners = path_quad(start, end, left + 0.007, right - 0.007, 0.038)
                mid = sum(corners, Vector()) / 4
                bottom = [Vector((v.x, v.y, v.z - 0.018)) for v in corners]
                top = [mid.lerp(v, 0.91) + Vector((0, 0, 0.009)) for v in corners]
                color = path_tile[(i * 7 + j * 3 + lane) % len(path_tile)]
                stone_b.add(bottom + top, [(3, 2, 1, 0), (4, 5, 6, 7)] + [(k, (k + 1) % 4, (k + 1) % 4 + 4, k + 4) for k in range(4)],
                            colors=[mix(color, path_grout, 0.28)] * 4 + [color] * 4)

    # ── house ──
    house_M = M((*HOUSE_POS, terrain_height(*HOUSE_POS) - 0.02), rot=(0, 0, HOUSE_ROT), scale=(HOUSE_SCALE,) * 3)

    def hbox(builder, sx, sy, sz, loc, radius=0.04, rot=(0, 0, 0), color=None, color_fn=None, seg=2, grain=None):
        bv, bf = rounded_box_mesh(sx, sy, sz, radius=radius, segments=seg)
        cols = None
        if color_fn is not None:
            cols = [color_fn(v) for v in bv]
        elif color is not None:
            cols = [color for _ in bv]
        local = M(loc, rot=rot)
        builder.add(bv, bf, colors=cols, matrix=house_M @ local, uvs=(grain_uvs(bv, grain) if grain else None))

    # foundation & walls
    hbox(stone_b, 2.12, 1.72, 0.44, (0, 0, 0.03), radius=0.07, color_fn=lambda p: mix(stone_dark, stone_light, 0.45 + 0.4 * fbm(p.x * 4, p.y * 4, 1.0)))
    hbox(plaster_b, 1.9, 1.5, 1.28, (0, 0, 0.24 + 0.64), radius=0.1, color_fn=lambda p: mix(srgb('#f4ead6'), srgb('#e4d5b8'), 0.35 + 0.5 * fbm(p.x * 2.5, p.y * 2.5, p.z * 2.5 + 2)))
    # timber frame
    timber = lambda p: mix(wood_dark, wood_mid, 0.35 + 0.4 * fbm(p.x * 5, p.y * 5, p.z * 5))
    for sx in (-1, 1):
        hbox(wood_b, 0.14, 0.1, 1.3, (sx * 0.86, -0.76, 0.9), radius=0.03, color_fn=timber, grain='z')
        hbox(wood_b, 0.14, 0.1, 1.3, (sx * 0.86, 0.76, 0.9), radius=0.03, color_fn=timber, grain='z')
    hbox(wood_b, 1.92, 0.1, 0.14, (0, -0.77, 1.46), radius=0.03, color_fn=timber, grain='x')
    hbox(wood_b, 1.92, 0.1, 0.14, (0, 0.77, 1.46), radius=0.03, color_fn=timber, grain='x')
    hbox(wood_b, 0.1, 1.52, 0.14, (-0.95, 0, 1.46), radius=0.03, color_fn=timber, grain='y')
    hbox(wood_b, 0.1, 1.52, 0.14, (0.95, 0, 1.46), radius=0.03, color_fn=timber, grain='y')
    # a diagonal brace on the front
    hbox(wood_b, 0.09, 0.08, 0.72, (0.72, -0.78, 1.14), radius=0.025, rot=(0, 0.62, 0), color_fn=timber, grain='z')
    hbox(wood_b, 0.09, 0.08, 0.62, (-0.72, -0.78, 1.16), radius=0.025, rot=(0, -0.55, 0), color_fn=timber, grain='z')

    # 地基：基础石盒外面砌一圈错落的石块，明暗暖冷不一，不再是半个圆角灰盒。
    for i in range(6):
        fx = -0.85 + i * 0.34
        sc = mix(stone_dark, stone_light, 0.42 + 0.36 * _hash3(i, 3.1, 1.2))
        if i % 3 == 0:
            sc = mix(sc, stone_mid, 0.4)
        for fy in (-0.855, 0.855):
            hbox(stone_b, 0.3 + 0.04 * _hash3(i, fy, 2), 0.075, 0.21, (fx + 0.03 * _hash3(i, fy, 3), fy, 0.12 + 0.012 * math.sin(i * 2 + fy * 3)), radius=0.035, rot=(0, 0, 0.03 * math.sin(i * 1.7 + fy)), color=sc)
    for i in range(4):
        fy = -0.58 + i * 0.39
        sc = mix(stone_dark, stone_light, 0.4 + 0.4 * _hash3(i, 7.7, 1.9))
        for fx in (-1.05, 1.05):
            hbox(stone_b, 0.075, 0.3, 0.21, (fx, fy, 0.12 + 0.012 * math.sin(i * 2 + fx)), radius=0.035, color=sc)

    # gables: a fan that follows the curved underside of the roof, so wall and roof meet cleanly
    ridge_z = 2.66
    wall_x = 0.95
    eave_z = 1.62
    x_max = 1.18
    roof_t = 0.09

    def roof_top(x):
        ax = abs(x)
        if ax <= wall_x:
            u = ax / wall_x
            return ridge_z - (ridge_z - eave_z) * (u ** 1.12)
        u = min(1.0, (ax - wall_x) / (x_max - wall_x))
        return eave_z - 0.13 * (u ** 1.5)

    def roof_bottom(x):
        return roof_top(x) - roof_t

    for y_pos, flip in ((-0.75, 1), (0.75, -1)):
        boundary = [Vector((-wall_x, y_pos, 1.52))]
        for i in range(9):
            x = -0.94 + 1.88 * (i / 8)
            boundary.append(Vector((x, y_pos, roof_bottom(x) + 0.004)))
        boundary.append(Vector((wall_x, y_pos, 1.52)))
        center = Vector((0.0, y_pos, 1.52))
        gv = [center] + boundary
        gf = []
        for i in range(len(boundary) - 1):
            a = 1 + i
            b = 2 + i
            gf.append((0, b, a) if flip > 0 else (0, a, b))
        gc = [mix(srgb('#f4ead6'), srgb('#e4d5b8'), 0.38) for _ in gv]
        plaster_b.add(gv, gf, colors=gc, matrix=house_M)

    # 屋面实底承托陶瓦，檐口露出厚度。
    def roof_side(sign):
        ny = 7
        y_half = 1.02
        xs = [wall_x * (i / 7) for i in range(8)] + [wall_x + (x_max - wall_x) * (i / 4) for i in range(1, 5)]
        nx = len(xs)
        top, bot, ctop, cbot = [], [], [], []
        for i in range(nx):
            x = sign * xs[i]
            for j in range(ny):
                y = -y_half + (j / (ny - 1)) * 2 * y_half
                z = roof_top(x)
                top.append(Vector((x, y, z)))
                bot.append(Vector((x, y, z - roof_t)))
                col = mix(roof_deep, roof_red, 0.28)
                ctop.append(col)
                cbot.append(tuple(c * 0.55 for c in col))
        faces = grid_faces(nx, ny, 0, flip=sign < 0)
        off = len(top)
        allv = top + bot
        allc = ctop + cbot
        faces += [tuple(off + i for i in reversed(f)) for f in grid_faces(nx, ny, 0, flip=sign < 0)]
        for i in range(nx - 1):
            faces.append((i * ny, off + i * ny, off + (i + 1) * ny, (i + 1) * ny))
            j = ny - 1
            faces.append(((i + 1) * ny + j, off + (i + 1) * ny + j, off + i * ny + j, i * ny + j))
        for j in range(ny - 1):
            i = nx - 1
            faces.append((i * ny + j, i * ny + j + 1, off + i * ny + j + 1, off + i * ny + j))
        roof_b.add(allv, faces, colors=allc, matrix=house_M)

    roof_side(1)
    roof_side(-1)

    # 屋脊：五段筒瓦 + 两头的脊头，不再是光溜溜的一根圆管
    for k in range(5):
        y0 = -1.0 + k * 0.4
        rv_, rf_ = tube_mesh([Vector((0, y0 + 0.012, ridge_z + 0.012)), Vector((0, y0 + 0.392, ridge_z + 0.012))], 0.086, sides=12)
        rc = mix(roof_deep, roof_red, 0.28 + 0.24 * _hash3(k, 2.2, 0.7))
        roof_b.add(rv_, rf_, colors=[rc] * len(rv_), matrix=house_M)
    for sy in (-1.05, 1.05):
        sv, sf = sphere_mesh(14, 10)
        roof_b.add(sv, sf, colors=[mix(roof_deep, roof_red, 0.42)] * len(sv), matrix=house_M @ M((0, sy, ridge_z + 0.035), scale=(0.1, 0.075, 0.12)))
        # 脊头的小瓦当
        cv, cf = ico_mesh(1)
        roof_b.add(cv, cf, colors=[roof_deep] * len(cv), matrix=house_M @ M((0, sy * 1.09, ridge_z + 0.035), scale=(0.05, 0.03, 0.06)))

    # 搭接陶瓦按坡面排布，露出来的下沿做成真正的弧边。
    clay = [srgb(c) for c in ('#a75041', '#b46048', '#b9644c', '#a45444', '#ae5a47')]
    for sign in (-1, 1):
        for row in range(9):
            x0 = 0.045 + row * 0.123
            x1 = min(x_max + 0.012, x0 + 0.168)
            for column in range(15):
                y = -0.997 + column * 0.142 + 0.071 * (row % 2)
                y0, y1 = max(-1.041, y - 0.069), min(1.041, y + 0.069)
                if y1 - y0 < 0.03:
                    continue
                verts, colors = [], []
                tile = clay[int(_hash3(row + sign * 3, column, 38) * len(clay)) % len(clay)]
                for u in (0, 0.55, 1):
                    for v in (0, 0.25, 0.5, 0.75, 1):
                        arch = math.sin(math.pi * v)
                        x = x0 + u * (x1 - x0 - 0.019 * (1 - arch))
                        z = roof_top(x) + 0.013 + arch * 0.032 + u * 0.026
                        verts.append(Vector((sign * x, y0 + v * (y1 - y0), z)))
                        colors.append(mix(tile, roof_deep, 0.19 * (1 - arch)))
                faces = grid_faces(3, 5, flip=sign < 0)
                for k in range(10, 15):
                    verts.append(verts[k] - Vector((0, 0, 0.026)))
                    colors.append(mix(tile, roof_deep, 0.52))
                for k in range(4):
                    face = (10 + k, 15 + k, 16 + k, 11 + k)
                    faces.append(face if sign > 0 else face[::-1])
                roof_b.add(verts, faces, colors=colors, matrix=house_M)

    # 封檐板（檐口下的深色木条）与山墙边沿的博风板：让屋顶的边不再是薄薄的一片瓦
    timber_edge = lambda p: mix(wood_dark, wood_mid, 0.35 + 0.35 * fbm(p.x * 5, p.y * 5, p.z * 5))
    for sign in (-1, 1):
        hbox(wood_b, 0.05, 2.08, 0.08, (sign * (x_max + 0.004), 0, eave_z - 0.13 - 0.022), radius=0.018, color_fn=timber_edge, grain='y')
        for gy in (-1.028, 1.028):
            pts = []
            for i in range(15):
                x = sign * x_max * (i / 14)
                pts.append(Vector((x, gy, roof_top(x) + 0.004)))
            bv_, bf_ = tube_mesh(pts, 0.028, sides=6)
            wood_b.add(bv_, bf_, colors=[mix(wood_dark, wood_mid, 0.4 + 0.25 * fbm(i * 0.4, gy, 1)) for i in range(len(bv_))], matrix=house_M, uvs=grain_uvs([Vector((p.x, p.y, p.z)) for p in bv_], 'x'))

    # chimney：两道略微凸出的石箍 + 原来的石帽
    chimney_col = lambda p: mix(stone_dark, srgb('#9a7b68'), 0.45 + 0.3 * fbm(p.x * 6, p.y * 6, p.z * 6))
    hbox(stone_b, 0.32, 0.32, 0.92, (0.56, 0.36, 2.36), radius=0.045, color_fn=chimney_col)
    hbox(stone_b, 0.355, 0.355, 0.055, (0.56, 0.36, 2.18), radius=0.02, color_fn=chimney_col)
    hbox(stone_b, 0.355, 0.355, 0.055, (0.56, 0.36, 2.52), radius=0.02, color_fn=chimney_col)
    hbox(stone_b, 0.42, 0.42, 0.08, (0.56, 0.36, 2.86), radius=0.03, color_fn=lambda p: mix(stone_dark, stone_light, 0.5))
    hbox(roof_b, 0.26, 0.26, 0.03, (0.56, 0.36, 2.905), radius=0.01, color=(0.02, 0.02, 0.02))

    # door（门板本体是网页里的可开合门，这里是门框、门楣与门槛）
    door_col = lambda p: mix(srgb('#7c4a2a'), srgb('#a56a3c'), 0.4 + 0.5 * fbm(p.x * 6, p.y * 6, p.z * 6))
    hbox(wood_b, 0.52, 0.07, 0.86, (-0.32, -0.775, 0.67), radius=0.1, color_fn=door_col, grain='z')
    hbox(wood_b, 0.62, 0.11, 0.08, (-0.32, -0.8, 1.155), radius=0.03, color_fn=timber, grain='x')
    hbox(wood_b, 0.07, 0.11, 0.96, (-0.625, -0.8, 0.7), radius=0.022, color_fn=timber, grain='z')
    hbox(wood_b, 0.07, 0.11, 0.96, (-0.015, -0.8, 0.7), radius=0.022, color_fn=timber, grain='z')
    hbox(wood_b, 0.66, 0.14, 0.05, (-0.32, -0.82, 0.235), radius=0.018, color_fn=lambda p: mix(wood_dark, wood_mid, 0.45))
    kv, kf = sphere_mesh(12, 8)
    metal_b.add(kv, kf, color=srgb('#e0b25c'), matrix=house_M @ Matrix.Translation((-0.13, -0.82, 0.67)) @ Matrix.Diagonal((0.04, 0.03, 0.04, 1)))
    # front window：加一圈外框、加一道窗台石，玻璃是暖奶油色而不是纯白贴片
    win_x, win_z = 0.5, 0.98
    warm_glass = (1.0, 0.93, 0.78)
    hbox(wood_b, 0.6, 0.085, 0.6, (win_x, -0.775, win_z), radius=0.035, color_fn=timber, grain='z')
    hbox(wood_b, 0.035, 0.09, 0.48, (win_x, -0.805, win_z), radius=0.01, color_fn=timber, grain='z')
    hbox(wood_b, 0.48, 0.09, 0.035, (win_x, -0.805, win_z), radius=0.01, color_fn=timber, grain='x')
    pv = [Vector((win_x - 0.22, -0.824, win_z - 0.22)), Vector((win_x + 0.22, -0.824, win_z - 0.22)), Vector((win_x + 0.22, -0.824, win_z + 0.22)), Vector((win_x - 0.22, -0.824, win_z + 0.22))]
    window_b.add(pv, [(0, 1, 2, 3)], colors=[warm_glass] * 4, matrix=house_M)
    shutter_dark, shutter_light = srgb('#3f645a'), srgb('#658c77')
    for sign in (-1, 1):
        x = win_x + sign * 0.369
        hbox(wood_b, 0.134, 0.065, 0.47, (x, -0.801, win_z), radius=0.019, color=shutter_dark)
        for row in range(6):
            hbox(wood_b, 0.119, 0.027, 0.044, (x, -0.84, win_z - 0.165 + row * 0.066), radius=0.008, color=shutter_light)
    hbox(stone_b, 0.65, 0.21, 0.059, (-0.32, -0.871, 1.237), radius=0.021, color=srgb('#d1ad90'))
    for x in (-0.57, -0.07):
        hbox(wood_b, 0.065, 0.091, 0.14, (x, -0.847, 1.159), radius=0.014, rot=(0.38, 0, 0), color=wood_mid)
    # side window (+X face)
    hbox(wood_b, 0.085, 0.54, 0.54, (0.97, 0.1, 0.98), radius=0.03, color_fn=timber, grain='y')
    hbox(wood_b, 0.09, 0.035, 0.4, (1.0, 0.1, 0.98), radius=0.01, color_fn=timber, grain='z')
    hbox(wood_b, 0.09, 0.4, 0.035, (1.0, 0.1, 0.98), radius=0.01, color_fn=timber, grain='y')
    sv2 = [Vector((1.005, -0.08, 0.78)), Vector((1.005, 0.28, 0.78)), Vector((1.005, 0.28, 1.18)), Vector((1.005, -0.08, 1.18))]
    window_b.add(sv2, [(0, 1, 2, 3)], colors=[warm_glass] * 4, matrix=house_M)
    # 近景露出的西墙用矮窗、百叶和窗台把大块灰泥分开。
    hbox(wood_b, 0.075, 0.56, 0.46, (-0.967, -0.10, 0.94), radius=0.03, color_fn=timber, grain='y')
    west_glass = [(-1.008, -0.32, 0.765), (-1.008, -0.32, 1.115), (-1.008, 0.12, 1.115), (-1.008, 0.12, 0.765)]
    window_b.add(west_glass, [(0, 1, 2, 3)], color=warm_glass, matrix=house_M)
    hbox(wood_b, 0.046, 0.034, 0.38, (-1.015, -0.10, 0.94), radius=0.009, color_fn=timber, grain='z')
    hbox(wood_b, 0.046, 0.46, 0.033, (-1.015, -0.10, 0.94), radius=0.009, color_fn=timber, grain='y')
    hbox(stone_b, 0.16, 0.62, 0.064, (-0.998, -0.10, 0.704), radius=0.02, color=stone_light)
    for y in (-0.46, 0.26):
        hbox(wood_b, 0.055, 0.14, 0.40, (-0.988, y, 0.94), radius=0.014, color=shutter_dark)
        for row in range(5):
            hbox(wood_b, 0.023, 0.118, 0.048, (-1.019, y, 0.804 + row * 0.068), radius=0.008, color=shutter_light)
    # 前窗下的窗台石
    hbox(stone_b, 0.72, 0.14, 0.05, (win_x, -0.83, 0.665), radius=0.02, color_fn=lambda p: mix(stone_dark, stone_light, 0.62))
    # round gable window
    disc_v = [Vector((0, -0.765, 2.12))]
    disc_cols = [warm_glass]
    for i in range(20):
        a = i / 20 * math.tau
        disc_v.append(Vector((math.cos(a) * 0.165, -0.765, 2.12 + math.sin(a) * 0.165)))
    disc_f = [(0, 1 + i, 1 + (i + 1) % 20) for i in range(20)]
    window_b.add(disc_v, disc_f, colors=disc_cols * len(disc_v), matrix=house_M)
    rv, rf = torus_mesh(R=0.17, r=0.028, major=24, minor=8)
    wood_b.add(rv, rf, colors=[wood_dark] * len(rv), matrix=house_M @ Matrix.Translation((0, -0.77, 2.12)) @ Euler((math.pi / 2, 0, 0), 'XYZ').to_matrix().to_4x4())

    # flower box under the front window（花在 add_flower 定义之后补上）
    hbox(wood_b, 0.6, 0.16, 0.14, (win_x, -0.9, 0.6), radius=0.03, color_fn=timber, grain='x')
    hbox(wood_b, 0.64, 0.18, 0.035, (win_x, -0.9, 0.675), radius=0.012, color_fn=lambda p: mix(wood_dark, wood_mid, 0.5), grain='x')

    # door steps
    hbox(stone_b, 0.66, 0.36, 0.1, (-0.32, -1.0, 0.02), radius=0.04, color_fn=lambda p: mix(stone_dark, stone_light, 0.55))

    # ── stone lantern ──
    lx, ly = LANTERN_POS
    lz = terrain_height(lx, ly) + 0.04
    lantern_M = Matrix.Translation((lx, ly, lz))
    # 后面草叶/花箱的循环会复用 lx、ly、lz 这些名字，先把石灯的标记位置记下来
    lantern_marker_pos = (lx, ly, lz + 0.95)

    def lantern_stone_col(p):
        n = fbm(p.x * 4 + 2, p.y * 4, p.z * 4)
        col = mix(stone_dark, stone_mid, 0.3 + 0.5 * n)
        # 只在屋檐边沿留一点青苔，不要整顶都发绿像蘑菇。
        if 0.72 < p.z < 1.32 and fbm(p.x * 5, p.y * 5, 4) > 0.62:
            col = mix(col, moss_mid, 0.38)
        return col

    pedestal_profile = [(0.0, 0.0), (0.37, 0.0), (0.4, 0.05), (0.38, 0.095), (0.28, 0.15), (0.2, 0.19), (0.17, 0.23), (0.16, 0.36), (0.185, 0.4), (0.16, 0.55), (0.19, 0.6), (0.27, 0.64), (0.37, 0.69), (0.38, 0.75), (0.34, 0.79), (0.0, 0.79)]
    pv, pf, _ = lathe_mesh(pedestal_profile, seg=26)
    cols = [lantern_stone_col(p) for p in pv]
    stone_b.add(pv, pf, colors=cols, matrix=lantern_M)
    box_z0, box_z1 = 0.79, 1.1
    for sx in (-1, 1):
        for sy in (-1, 1):
            bv, bf = rounded_box_mesh(0.07, 0.07, box_z1 - box_z0, radius=0.015)
            stone_b.add(bv, bf, colors=[mix(stone_dark, stone_light, 0.6)] * len(bv), matrix=lantern_M @ Matrix.Translation((sx * 0.16, sy * 0.16, (box_z0 + box_z1) / 2)))
    # glowing panes on four sides
    for ang in (0, math.pi / 2, math.pi, -math.pi / 2):
        dx, dy = math.cos(ang), math.sin(ang)
        px, py = dx * 0.155, dy * 0.155
        tx, ty = -dy * 0.13, dx * 0.13
        pv4 = [Vector((px - tx, py - ty, box_z0 + 0.04)), Vector((px + tx, py + ty, box_z0 + 0.04)), Vector((px + tx, py + ty, box_z1 - 0.04)), Vector((px - tx, py - ty, box_z1 - 0.04))]
        lantern_glow_b.add(pv4, [(0, 1, 2, 3)], colors=[(1.0, 0.93, 0.78)] * 4, matrix=lantern_M)
    roof_profile = [(0.0, 1.12), (0.32, 1.12), (0.52, 1.15), (0.61, 1.22), (0.6, 1.27), (0.45, 1.3), (0.3, 1.38), (0.17, 1.47), (0.11, 1.51), (0.09, 1.55), (0.0, 1.56)]
    rv2, rf2, _ = lathe_mesh(roof_profile, seg=32)
    cols = [lantern_stone_col(p) for p in rv2]
    stone_b.add(rv2, rf2, colors=cols, matrix=lantern_M)
    # 屋檐一圈滴水的石线脚
    tr_, tf_ = torus_mesh(R=0.59, r=0.03, major=28, minor=7)
    stone_b.add(tr_, tf_, colors=[mix(stone_dark, stone_mid, 0.55)] * len(tr_), matrix=lantern_M @ Matrix.Translation((0, 0, 1.245)))
    # 四角微微翘起的檐角
    for sx in (-1, 1):
        for sy in (-1, 1):
            cv_, cf_ = ico_mesh(1)
            stone_b.add(cv_, cf_, colors=[mix(stone_dark, stone_mid, 0.52)] * len(cv_), matrix=lantern_M @ M((sx * 0.42, sy * 0.42, 1.255), rot=(0, 0, sx * sy * 0.4), scale=(0.085, 0.085, 0.05)))
    # 顶上的莲座与小石珠
    lt_, lf_ = torus_mesh(R=0.085, r=0.03, major=18, minor=6)
    stone_b.add(lt_, lf_, colors=[mix(stone_dark, stone_mid, 0.6)] * len(lt_), matrix=lantern_M @ Matrix.Translation((0, 0, 1.565)))
    fv, ff = sphere_mesh(16, 10)
    stone_b.add(fv, ff, colors=[mix(stone_dark, stone_light, 0.66)] * len(fv), matrix=lantern_M @ Matrix.Translation((0, 0, 1.64)) @ Matrix.Diagonal((0.082, 0.082, 0.1, 1)))

    # ── bridge ──
    b0 = Vector((0.25, -0.7, 0.0))
    b1 = Vector((3.94, -0.78, 0.0))
    arch = 0.46
    deck_len = (b1 - b0).length
    for i in range(9):
        t = (i + 0.5) / 9
        x = b0.x + (b1.x - b0.x) * t + (rnd.random() - 0.5) * 0.012
        y = b0.y + (b1.y - b0.y) * t
        z = 0.12 + arch * math.sin(math.pi * t) + (rnd.random() - 0.5) * 0.006
        slope = arch * math.pi * math.cos(math.pi * t) / deck_len
        bv, bf = rounded_box_mesh(0.34, 0.88, 0.06, radius=0.022)
        cols = [mix(wood_mid, wood_light, 0.22 + 0.42 * fbm(i * 2.1 + v.x * 2, v.y * 1.3, 1.0) + 0.12 * fbm(i, v.y * 4, 2)) for v in bv]
        wood_b.add(bv, bf, colors=cols, matrix=M((x, y, z), rot=(0, -math.atan(slope), 0)), uvs=grain_uvs(bv, 'y'))
    # 桥板下面的两条纵梁
    for sy in (-0.33, 0.33):
        pts = []
        for i in range(13):
            t = i / 12
            pts.append(Vector((b0.x - 0.05 + (deck_len + 0.1) * t, b0.y + (b1.y - b0.y) * t + sy, 0.05 + arch * math.sin(math.pi * t))))
        tv, tf = tube_mesh(pts, 0.048, sides=8)
        wood_b.add(tv, tf, colors=[mix(wood_dark, wood_mid, 0.3 + 0.2 * fbm(i * 0.5, sy, 1)) for i in range(len(tv))], uvs=grain_uvs(tv, 'x'))
    for sy in (-0.44, 0.44):
        pts, radii = [], []
        for i in range(13):
            t = i / 12
            pts.append(Vector((b0.x + (b1.x - b0.x) * t, b0.y + (b1.y - b0.y) * t + sy, 0.05 + arch * math.sin(math.pi * t))))
            radii.append(0.04)
        tv, tf = tube_mesh(pts, radii, sides=8)
        wood_b.add(tv, tf, colors=[wood_dark] * len(tv), uvs=grain_uvs(tv, 'x'))
        # posts & rail
        post_t = [0.12, 0.38, 0.62, 0.88]
        for pi_, t in enumerate(post_t):
            px = b0.x + (b1.x - b0.x) * t
            py = b0.y + (b1.y - b0.y) * t + sy
            pz = 0.12 + arch * math.sin(math.pi * t)
            bv, bf = rounded_box_mesh(0.075, 0.075, 0.5, radius=0.022)
            wood_b.add(bv, bf, colors=[mix(wood_dark, wood_mid, 0.25 + 0.3 * _hash3(pi_, sy, 1)) for _ in bv], matrix=M((px, py, pz + 0.24)), uvs=grain_uvs(bv, 'z'))
            cv_, cf_ = rounded_box_mesh(0.11, 0.11, 0.045, radius=0.018)
            wood_b.add(cv_, cf_, colors=[wood_mid] * len(cv_), matrix=M((px, py, pz + 0.51)))
            sv_, sf_ = sphere_mesh(10, 6)
            wood_b.add(sv_, sf_, colors=[wood_dark] * len(sv_), matrix=M((px, py, pz + 0.545), scale=(0.035, 0.035, 0.03)))
            # 柱子朝桥内侧的一根短斜撑
            inward = 1 if (py - b0.y) < (b1.y - b0.y) * t + sy else -1
            bv2, bf2 = rounded_box_mesh(0.032, 0.032, 0.28, radius=0.01)
            wood_b.add(bv2, bf2, colors=[wood_dark] * len(bv2), matrix=M((px + 0.07 * (1 if t < 0.5 else -1), py, pz + 0.32), rot=(0, 0.62 * (1 if t < 0.5 else -1), 0)), uvs=grain_uvs(bv2, 'z'))
        rail_pts = []
        for i in range(9):
            t = 0.08 + 0.84 * (i / 8)
            rail_pts.append(Vector((b0.x + (b1.x - b0.x) * t, b0.y + (b1.y - b0.y) * t + sy, 0.58 + arch * math.sin(math.pi * t))))
        rv3, rf3 = tube_mesh(rail_pts, 0.036, sides=8)
        wood_b.add(rv3, rf3, colors=[mix(wood_mid, wood_light, 0.35)] * len(rv3), uvs=grain_uvs(rv3, 'x'))
        mid_pts = [Vector((p.x, p.y, p.z - 0.2)) for p in rail_pts]
        mv, mf = tube_mesh(mid_pts, 0.022, sides=6)
        wood_b.add(mv, mf, colors=[wood_mid] * len(mv), uvs=grain_uvs(mv, 'x'))
    # 两头的落脚石
    add_stone_blob(0.12, -0.66, terrain_height(0.12, -0.66) + 0.035, 0.3, 0.26, 0.08, 41.3, rot=0.4, mossy=0.15, tone=0.45, flatten=0.0)
    add_stone_blob(4.08, -0.72, terrain_height(4.08, -0.72) + 0.035, 0.3, 0.26, 0.08, 42.7, rot=1.1, mossy=0.15, tone=0.55, flatten=0.0)

    # ── fence along the back-left rim ──
    fence_angles = [2.72 + i * (0.94 / 8) for i in range(9)]
    fpts = []
    for i, a in enumerate(fence_angles):
        r = boundary_radius(a) - 0.75
        x, y = r * math.cos(a), r * math.sin(a)
        z = terrain_height(x, y)
        fpts.append(Vector((x, y, z)))
        hgt = 0.56 + 0.06 * _hash3(i, 1.7, 2.1)
        tilt = (0.035 * math.sin(i * 2), 0.035 * math.cos(i * 1.7), a)
        bv, bf = rounded_box_mesh(0.092, 0.092, hgt, radius=0.028)
        wood_col = mix(wood_mid, wood_light, 0.25 + 0.35 * _hash3(i, 3.7, 1.2))
        wood_b.add(bv, bf, colors=[wood_col] * len(bv), matrix=M((x, y, z + hgt / 2 - 0.02), rot=tilt), uvs=grain_uvs(bv, 'z'))
        cv_, cf_ = rounded_box_mesh(0.13, 0.13, 0.04, radius=0.016)
        wood_b.add(cv_, cf_, colors=[mix(wood_dark, wood_mid, 0.55)] * len(cv_), matrix=M((x, y, z + hgt - 0.01), rot=tilt))
    for h in (0.24, 0.47):
        for seg in range(len(fpts) - 1):
            p0_, p1_ = fpts[seg], fpts[seg + 1]
            rr = tube_mesh([Vector((p0_.x, p0_.y, p0_.z + h)), Vector((p1_.x, p1_.y, p1_.z + h))], 0.03, sides=7, cap_start=False, cap_end=False)
            wood_b.add(rr[0], rr[1], colors=[mix(wood_mid, wood_light, 0.45 + 0.15 * _hash3(seg, h, 1))] * len(rr[0]), uvs=grain_uvs(rr[0], 'x' if abs(p1_.x - p0_.x) > abs(p1_.y - p0_.y) else 'y'))

    # ── mailbox ──
    mx, my = -3.25, -1.78
    mz = terrain_height(mx, my)
    # 木柱 + 柱帽 + 脚下的一小片土
    pv_, pf_ = rounded_box_mesh(0.095, 0.095, 0.76, radius=0.024)
    wood_b.add(pv_, pf_, colors=[mix(wood_mid, wood_light, 0.35 + 0.3 * fbm(0, 0.2, 2)) for _ in pv_], matrix=M((mx, my, mz + 0.37)), uvs=grain_uvs(pv_, 'z'))
    pv2, pf2 = rounded_box_mesh(0.135, 0.135, 0.05, radius=0.02)
    wood_b.add(pv2, pf2, colors=[wood_dark] * len(pv2), matrix=M((mx, my, mz + 0.775)))
    red_a, red_b, red_hi = srgb('#c94f3d'), srgb('#9f3a2e'), srgb('#d96a52')
    mb_M = Matrix.Translation((mx - 0.04, my, mz + 0.86)) @ Euler((0, 0, 0.25), 'XYZ').to_matrix().to_4x4()

    def red_col(p, seed=0.0):
        n = fbm(p.x * 5 + seed, p.y * 5, p.z * 5)
        t = clamp(0.38 + 0.42 * n + 0.22 * (p.z + 0.1))
        return mix(red_b, mix(red_a, red_hi, smoothstep(0.55, 0.95, t) * 0.6), t)

    # 箱体：圆角盒 + 半圆拱顶
    bv, bf = rounded_box_mesh(0.42, 0.25, 0.21, radius=0.055)
    metal_b.add(bv, bf, colors=[red_col(v) for v in bv], matrix=mb_M)
    rv_, rf_ = tube_mesh([Vector((-0.205, 0, 0.105)), Vector((0.205, 0, 0.105))], 0.132, sides=16)
    rv_scaled = [Vector((p.x, p.y * 0.96, p.z)) for p in rv_]
    metal_b.add(rv_scaled, rf_, colors=[red_col(p, 1.5) for p in rv_scaled], matrix=mb_M)
    # 正面的小门 + 投信口 + 小把手
    dv, df = rounded_box_mesh(0.28, 0.025, 0.15, radius=0.03)
    metal_b.add(dv, df, colors=[mix(red_b, red_a, 0.35) for _ in dv], matrix=mb_M @ Matrix.Translation((0, -0.132, -0.015)))
    slv, slf = rounded_box_mesh(0.2, 0.02, 0.024, radius=0.008)
    metal_b.add(slv, slf, colors=[(0.08, 0.06, 0.05)] * len(slv), matrix=mb_M @ Matrix.Translation((0, -0.148, 0.028)))
    kv_, kf_ = sphere_mesh(10, 6)
    metal_b.add(kv_, kf_, colors=[srgb('#e8c25a')] * len(kv_), matrix=mb_M @ Matrix.Translation((0, -0.15, -0.055)) @ Matrix.Diagonal((0.026, 0.018, 0.026, 1)))
    # 旗子：细杆 + 一面小旗
    fv, ff = rounded_box_mesh(0.018, 0.018, 0.3, radius=0.006)
    metal_b.add(fv, ff, colors=[srgb('#e8c25a')] * len(fv), matrix=mb_M @ Matrix.Translation((0.225, -0.035, 0.14)))
    fgv, fgf = rounded_box_mesh(0.02, 0.13, 0.085, radius=0.012)
    metal_b.add(fgv, fgf, colors=[srgb('#e9b949')] * len(fgv), matrix=mb_M @ Matrix.Translation((0.236, -0.1, 0.245)))

    # ── mushrooms ──
    def add_mushroom(x, y, s, cap_col):
        z = terrain_height(x, y)
        stem_prof = [(0.0, 0.0), (0.05 * s, 0.0), (0.035 * s, 0.1 * s), (0.045 * s, 0.18 * s), (0.0, 0.18 * s)]
        sv, sf, _ = lathe_mesh(stem_prof, seg=12)
        mushroom_b.add(sv, sf, colors=[srgb('#f2ead6')] * len(sv), matrix=Matrix.Translation((x, y, z)))
        cap_prof = [(0.0, 0.16 * s), (0.11 * s, 0.16 * s), (0.14 * s, 0.2 * s), (0.12 * s, 0.27 * s), (0.06 * s, 0.31 * s), (0.0, 0.315 * s)]
        cv, cf, _ = lathe_mesh(cap_prof, seg=18)
        cols = [cap_col if p.z > 0.17 * s else srgb('#e7d8bc') for p in cv]
        mushroom_b.add(cv, cf, colors=cols, matrix=Matrix.Translation((x, y, z)))
        for k in range(4):
            a = k * 1.7 + 0.4
            dv, df = ico_mesh(0)
            mushroom_b.add(dv, df, colors=[srgb('#fff8e8')] * len(dv), matrix=Matrix.Translation((x + math.cos(a) * 0.075 * s, y + math.sin(a) * 0.075 * s, z + 0.275 * s)) @ Matrix.Diagonal((0.022 * s, 0.022 * s, 0.016 * s, 1)))

    for (x, y, s) in [(-4.22, 2.98, 1.0), (-4.0, 3.12, 0.7), (-3.95, 2.88, 0.55), (3.3, 0.28, 0.8), (3.55, 0.2, 0.55), (-3.12, -1.98, 0.65)]:
        add_mushroom(x, y, s, srgb('#c8473b'))

    # ── wildflowers + grass tufts ──
    flower_cols = [srgb('#f6a8c4'), srgb('#fff4dc'), srgb('#f6cf5c'), srgb('#c9b3ea'), srgb('#f2917a'), srgb('#ffe7b0')]
    flower_centers = [srgb('#f3cf58'), srgb('#f0b94a'), srgb('#f7d873')]

    def petal_mesh(length, width, cup):
        rows_n, cols_n = 3, 2
        vv = []
        for i in range(rows_n + 1):
            t = i / rows_n
            hw = width * 0.5 * (math.sin(math.pi * (0.1 + 0.88 * t)) ** 0.72)
            for j in range(cols_n + 1):
                u = (j / cols_n) * 2 - 1
                vv.append(Vector((t * length, u * hw, cup * (1 - u * u) * t - 0.3 * cup * t * t)))
        return vv, grid_faces(rows_n + 1, cols_n + 1)

    def add_flower(x, y, z, s, petal_col, center_col, rnd, stem_h=None):
        # 一朵小花：弯曲的细茎、两片叶、5–6 片微微上翘的花瓣和一颗凸起的花心。
        H = stem_h if stem_h is not None else (0.16 + 0.12 * rnd.random()) * s
        lean = (rnd.random() - 0.5) * 0.12
        bend = rnd.random() * math.tau
        bx, by = math.cos(bend) * 0.05 * s, math.sin(bend) * 0.05 * s
        stem = [
            Vector((x, y, z - 0.02)),
            Vector((x + bx * 0.3, y + by * 0.3, z + H * 0.42)),
            Vector((x + bx * 0.8 + lean, y + by * 0.8, z + H)),
        ]
        sv, sf = tube_mesh(stem, [0.009 * s, 0.007 * s, 0.006 * s], sides=5)
        grass_b.add(sv, sf, colors=[shade(0.62)] * len(sv))
        tx, ty, tz = stem[-1].x, stem[-1].y, stem[-1].z
        lv, lf = petal_mesh(0.075 * s, 0.042 * s, 0.02 * s)
        for li in range(2):
            ang = bend + li * 2.3 + rnd.random()
            grass_b.add(lv, lf, colors=[shade(0.8, warm=0.1)] * len(lv), matrix=M((x + bx * 0.45, y + by * 0.45, z + H * 0.52), rot=(0.25, 0.3, ang)))
        n_petals = 5 + (1 if rnd.random() > 0.5 else 0)
        spin = rnd.random() * math.tau
        tilt = 0.12 + 0.22 * rnd.random()
        pv, pf = petal_mesh(0.095 * s, 0.068 * s, 0.022 * s)
        rim = mix(petal_col, (1, 1, 1), 0.35)
        for k in range(n_petals):
            ang = spin + (k / n_petals) * math.tau
            base_cols = [mix(petal_col, rim, clamp(0.15 + 0.85 * (v.x / (0.095 * s)))) for v in pv]
            flowers_b.add(pv, pf, colors=base_cols, matrix=M((tx, ty, tz), rot=(0, -tilt, ang)))
        cv, cf = sphere_mesh(10, 6)
        flowers_b.add(cv, cf, colors=[center_col] * len(cv), matrix=M((tx, ty, tz + 0.016 * s), scale=(0.032 * s, 0.032 * s, 0.026 * s)))

    # 前窗花箱里的花：一排小花，颜色粉、奶白、鹅黄、珊瑚交替，再加几片垂下来的叶子
    for i in range(7):
        lx = 0.5 - 0.24 + i * 0.08
        wx_, wy_, wz_ = house_M @ Vector((lx, -0.915 + 0.015 * math.sin(i * 2.1), 0.69))
        add_flower(wx_, wy_, wz_, 0.62 + 0.08 * (i % 2), flower_cols[(i * 2) % len(flower_cols)], flower_centers[i % len(flower_centers)], rnd, stem_h=0.085 + 0.04 * (i % 3))
    for k in range(3):
        lx = -0.02 + k * 0.26
        for j in range(2):
            pv_, pf_ = petal_mesh(0.085, 0.05, 0.02)
            wx_, wy_, wz_ = house_M @ Vector((lx - 0.02 * j, -0.985 - 0.008 * j, 0.62 - j * 0.085))
            grass_b.add(pv_, pf_, colors=[shade(0.82, warm=0.1)] * len(pv_), matrix=M((wx_, wy_, wz_), rot=(0.25, 1.45, 0.4 + k * 1.2 + j * 0.5)))

    # 玻璃窗和桥边各留一片花圃。石砌外缘与低矮地被把花簇收在内部。
    beds = [((-4.08, -1.45), (0.77, 0.36), 0.5, 0, 12),
            ((0.14, -2.72), (0.94, 0.43), -0.12, 1, 16),
            ((4.37, -1.78), (0.65, 0.27), 1.28, 2, 12),
            ((0.43, 2.05), (0.65, 0.34), 0.35, 0, 8)]
    for (x, y), (rx, ry), angle, color_id, flower_count in beds:
        def bed_point(t, r):
            u = rx * r * math.cos(t)
            v = ry * r * math.sin(t) * (0.91 + 0.09 * math.cos(t))
            return x + u * math.cos(angle) - v * math.sin(angle), y + u * math.sin(angle) + v * math.cos(angle)

        points = [bed_point(i * math.tau / 30, 1) for i in range(31)]
        curb = [Vector((px, py, terrain_height(px, py) + 0.036)) for px, py in points]
        v, f = tube_mesh(curb, 0.037, sides=7, cap_start=False, cap_end=False)
        stone_b.add(v, f, color=srgb('#c2ae94'))
        bed_v = [Vector((x, y, terrain_height(x, y) + 0.037))] + curb[:-1]
        bed_f = [(0, 1 + i, 1 + (i + 1) % 30) for i in range(30)]
        bush_b.add(bed_v, bed_f, colors=[srgb('#50664b')] + [srgb('#655e45')] * 30)
        for i in range(flower_count):
            t = i * 2.399963
            r = 0.84 * math.sqrt((i + 0.5) / flower_count)
            fx, fy = bed_point(t, r)
            col_idx = 0 if (i % 5 == 0) else color_id
            add_flower(fx, fy, terrain_height(fx, fy) + 0.041, 0.74 + 0.27 * rnd.random(),
                       flower_cols[col_idx], flower_centers[col_idx], rnd)

    # 一小簇一小簇的草：每片草叶 4 段弯曲、根宽尖细，带根深→尖黄绿的渐变。
    def add_blade(x, y, z, ang, height, lean, width, shade_base):
        dx_herb, dy_herb = x - HERB_SPOT[0], y - HERB_SPOT[1]
        u = dx_herb * math.cos(HERB_ROT) + dy_herb * math.sin(HERB_ROT)
        v = -dx_herb * math.sin(HERB_ROT) + dy_herb * math.cos(HERB_ROT)
        if abs(u) < 1.41 and abs(v) < 0.54:
            return
        wx, wy = -math.sin(ang), math.cos(ang)
        dx, dy = math.cos(ang), math.sin(ang)
        rows_n = 4
        verts, cols, faces = [], [], []
        for i in range(rows_n + 1):
            t = i / rows_n
            reach = lean * height * (t ** 1.75)
            lift = height * (t - 0.16 * t * t)
            cx = x + dx * reach
            cy = y + dy * reach
            cz = z + lift
            w = width * ((1 - t) ** 0.78) * (0.7 + 0.3 * math.sin(math.pi * min(1.0, t * 1.5 + 0.12)))
            sh = shade_base * (0.62 + 0.5 * t)
            if i == rows_n:
                verts.append(Vector((cx, cy, cz + 0.005)))
                cols.append(shade(1.08, warm=0.5))
            else:
                verts.append(Vector((cx - wx * w, cy - wy * w, cz)))
                cols.append(shade(sh * 0.84, warm=0.06))
                verts.append(Vector((cx + wx * w, cy + wy * w, cz)))
                cols.append(shade(sh * 1.06, warm=0.18))
        for i in range(rows_n - 1):
            a_ = i * 2
            b_ = a_ + 2
            faces.append((a_, a_ + 1, b_ + 1, b_))
        a_ = (rows_n - 1) * 2
        tip = rows_n * 2
        faces.append((a_, a_ + 1, tip))
        grass_b.add(verts, faces, colors=cols)

    def add_grass_tuft(x, y, z, scale, blades, shade_base=1.0, rng=rnd):
        for b in range(blades):
            a = rng.random() * math.tau
            central = 1.15 - 0.35 * abs((b / max(1, blades - 1)) - 0.5)
            bh = (0.15 + rng.random() * 0.17) * scale * central
            lean = 0.22 + rng.random() * 0.62
            w = (0.02 + rng.random() * 0.013) * scale
            ox = math.cos(a) * 0.045 * scale * rng.random()
            oy = math.sin(a) * 0.045 * scale * rng.random()
            add_blade(x + ox, y + oy, z - 0.015, a + (rng.random() - 0.5) * 0.8, bh, lean, w, shade_base * (0.88 + rng.random() * 0.24))

    # 成片栽种庭院边缘，给步道和草坪中心留空。
    for gx, gy, spread in [(-4.15, -1.0, 0.77), (-2.95, -2.9, 0.84), (0.0, -2.85, 0.7),
                           (3.05, -2.4, 0.8), (2.90, 1.66, 0.44), (1.45, 2.25, 0.7), (-3.95, 2.3, 0.75)]:
        for i in range(13):
            a = rnd.random() * math.tau
            r = spread * math.sqrt(rnd.random())
            x, y = gx + math.cos(a) * r, gy + math.sin(a) * r
            if pond_distance(x, y) > 1.16:
                add_grass_tuft(x, y, terrain_height(x, y), 0.62 + 0.4 * rnd.random(), 4 + i % 3)
    # 几处特意添的大草丛：石灯脚下、信箱旁、小屋转角与池边
    for (gx, gy, gs) in [(-1.42, -1.25, 1.2), (-1.02, -1.82, 1.1), (-3.0, -1.5, 1.15), (-3.55, -1.34, 1.0), (-1.05, 0.62, 1.15), (-2.55, 0.62, 1.0), (3.17, 0.06, 1.1), (0.93, -0.08, 1.05), (0.6, -2.9, 1.1), (5.65, -0.65, 1.0), (-4.35, 2.35, 1.1), (3.02, 1.9, 1.15)]:
        add_grass_tuft(gx, gy, terrain_height(gx, gy), gs, 8, 1.02)

    # 用独立种子给几个留白的大面补短草，簇间仍能看见地表；不盖住塘边、茶座或步道。
    turf_rng = random.Random(10213)
    for gx, gy, spread in [(-4.95, -3.20, 0.72), (-2.65, -4.93, 0.82), (1.1, -5.30, 0.75),
                           (3.45, -4.35, 1.04), (5.23, -2.75, 1.14), (0.1, 3.86, 0.95)]:
        for _ in range(18):
            a = turf_rng.random() * math.tau
            r = spread * math.sqrt(turf_rng.random())
            x, y = gx + math.cos(a) * r, gy + math.sin(a) * r
            if math.hypot(x, y) > 0.89 * boundary_radius(math.atan2(y, x)) or pond_distance(x, y) < 1.22:
                continue
            add_grass_tuft(x, y, terrain_height(x, y), turf_rng.uniform(0.36, 0.63), 4, 1.14, turf_rng)

    planting_rnd = random.Random(4902)
    fern_dark, fern_tip = srgb('#3b6950'), srgb('#a7c36e')
    leaf_v, leaf_f = petal_mesh(1, 0.44, 0.16)

    def add_fern(origin, size, turn, hanging=False):
        # 一根弧形叶轴两边各长一列小叶。岩壁上的几株沿同一走势向下垂。
        for frond in range(3):
            angle = turn + (frond - 1) * 0.86
            forward = Vector((math.cos(angle), math.sin(angle), 0))
            span = size * (1 - 0.16 * abs(frond - 1))
            arch = -0.96 if hanging else 0.38
            spine = [origin + forward * (span * t) + Vector((0, 0, span * (0.65 * math.sin(t * 2.1) + arch * t)))
                     for t in (0, 0.2, 0.4, 0.6, 0.8, 1)]
            v, f = tube_mesh(spine, [span * r for r in (0.021, 0.018, 0.015, 0.012, 0.008, 0.004)], sides=5)
            grass_b.add(v, f, color=mix(fern_dark, fern_tip, 0.29))
            for i, point in enumerate(spine[1:5], 1):
                width = span * (0.37 - i * 0.055)
                colors = [mix(fern_dark, fern_tip, 0.25 + 0.29 * v.x + 0.07 * i) for v in leaf_v]
                for side in (-1, 1):
                    grass_b.add(leaf_v, leaf_f, colors=colors,
                                matrix=M(point, rot=(0, -0.28 if not hanging else 0.50, angle + side * (1.20 - 0.11 * i)),
                                         scale=(width, width, width)))

    # 池岸、围栏内侧和前缘各有独立的植物群落，步道和前景取景线留空。
    for gx, gy, span, angle, palette in [
        (-3.62, -2.95, 0.74, 0.55, 1), (-2.77, -3.99, 0.72, 0.37, 3),
        (-1.03, -4.62, 0.94, 0.20, 1), (0.82, -4.20, 0.70, 0.58, 3),
        (2.75, -3.63, 0.72, 0.94, 1), (4.45, -1.38, 0.63, 1.12, 3),
        (-3.52, 1.60, 0.66, 0.81, 1),
    ]:
        for i in range(11):
            u = span * (2 * i / 10 - 1)
            v = planting_rnd.uniform(-0.19, 0.19) * (1 - 0.4 * abs(u) / span)
            x = gx + math.cos(angle) * u - math.sin(angle) * v
            y = gy + math.sin(angle) * u + math.cos(angle) * v
            z = terrain_height(x, y)
            add_grass_tuft(x, y, z, planting_rnd.uniform(0.75, 1.18), 6)
            if i in (2, 5, 7):
                add_fern(Vector((x, y, z - 0.01)), planting_rnd.uniform(0.27, 0.46), angle + 0.9)
            if i in (3, 4, 5, 6, 9):
                add_flower(x, y, z, planting_rnd.uniform(0.74, 1.02), flower_cols[palette], flower_centers[0],
                           planting_rnd, stem_h=planting_rnd.uniform(0.22, 0.42))

    for angle, size in [(-2.40, 0.53), (-1.83, 0.61), (-1.73, 0.42), (-1.12, 0.50), (-0.42, 0.48)]:
        x, y = under_xy(angle, 0.075)
        z = under_z(angle, 0.075, x, y)
        add_fern(Vector((x, y, z + 0.04)), size, angle, hanging=True)

    # 池岸两片窄叶香蒲，借高差框住池塘，保留水面原有的游鱼和季节荷花。
    reed_seed = srgb('#9c6c48')
    cv, cf = sphere_mesh(10, 8)
    for angle, turn in [(-1.60, 0.13), (-0.27, 1.27)]:
        gx, gy = pond_point(angle, 1.055)
        for i in range(6):
            offset = (i - 2.5) * 0.077
            x = gx + math.cos(turn) * offset
            y = gy + math.sin(turn) * offset
            z = terrain_height(x, y) - 0.018
            height = 0.39 + 0.28 * math.sin((i + 1) * math.pi / 7)
            add_blade(x, y, z, turn + 1.22 * (-1) ** i, height * 0.84, 0.71, 0.031, 0.90)
            tips = [Vector((x, y, z)), Vector((x + 0.023, y + 0.014, z + height * 0.6)),
                    Vector((x + 0.054, y + 0.029, z + height))]
            v, f = tube_mesh(tips, [0.016, 0.012, 0.008], sides=5)
            grass_b.add(v, f, color=mix(fern_dark, fern_tip, 0.35))
            grass_b.add(cv, cf, color=mix(reed_seed, stone_light, 0.05 * i),
                        matrix=M(tips[-1], rot=(-0.085, 0.14, 0), scale=(0.04, 0.04, 0.095)))

    # 围栏尽头是一张靠池的小木凳，凳脚与石面一同落在草地。
    rest_x, rest_y = -2.28, -4.19
    bench = M((rest_x, rest_y, terrain_height(rest_x, rest_y)), rot=(0, 0, -0.54))
    for x in (-0.47, 0.47):
        v, f = rounded_box_mesh(0.22, 0.42, 0.34, radius=0.048)
        stone_b.add(v, f, color=srgb('#9f9f91'), matrix=bench @ M((x, 0, 0.125)))
    v, f = rounded_box_mesh(1.32, 0.12, 0.095, radius=0.029)
    for i in range(3):
        color = mix(wood_light, wood_mid, 0.29 + i * 0.09)
        wood_b.add(v, f, colors=[mix(color, wood_light, 0.28 * vtx.z / 0.048) for vtx in v],
                   matrix=bench @ M((0, (i - 1) * 0.14, 0.32)), uvs=grain_uvs(v))
    for i, (x, y, size) in enumerate([(-2.17, -3.77, 0.21), (-2.06, -3.45, 0.24),
                                     (-2.17, -3.13, 0.24), (-2.39, -2.85, 0.20)]):
        add_stone_blob(x, y, terrain_height(x, y) + 0.005, size * 1.35, size * 0.78, 0.068,
                       49 + i, rot=-0.45, mossy=0.16, tone=0.63)

    # 木平台贴着桌榻收边；把原来放在池前的两畦移到小屋外侧。
    # 固定桌凳与杯碟合批；活动壶、杯和液面有各自的局部原点。
    tea_frame = M((*TEA_SPOT, 0), rot=(0, 0, 0.12))
    herb_frame = M((*HERB_SPOT, 0), rot=(0, 0, HERB_ROT))
    cedar = srgb('#ac895f')
    celadon, rim_glaze = srgb('#82a99b'), srgb('#cbdacf')

    def ground_on(frame, x, y):
        p = frame @ Vector((x, y, 0))
        return terrain_height(p.x, p.y)

    def garden_box(builder, frame, pos, size, col, radius=0.025, grain=None):
        v, f = rounded_box_mesh(*size, radius=radius, segments=1)
        colors = [mix(col, wood_light if grain else stone_light, 0.08 * smoothstep(-0.01, 0.05, p.z)) for p in v]
        builder.add(v, f, colors=colors, matrix=frame @ M(pos), uvs=grain_uvs(v, grain) if grain else None)

    def garden_lathe(builder, frame, pos, profile, color, seg=18, grain=None):
        v, f, col = lathe_mesh(profile, seg=seg, color_fn=color if callable(color) else lambda _: color)
        builder.add(v, f, colors=col, matrix=frame @ M(pos), uvs=grain_uvs(v, grain) if grain else None)

    # 保留原台面高与动作锚点，只收台面轮廓。桥侧仍留出完整的踏步和起身区。
    deck_z = max(ground_on(tea_frame, x, y) for x in (-1.99, 0, 1.99) for y in (-1.4, 0, 1.4)) + 0.112
    for span, (x0, x1, y0, y1, boards) in enumerate(TEA_DECK_SECTIONS):
        pitch = (x1 - x0) / boards
        for i in range(boards):
            x = x0 + (i + 0.5) * pitch
            col = mix(cedar, wood_mid, 0.31 + 0.24 * _hash3(i + 10 * span, 14.6, 2))
            garden_box(wood_b, tea_frame, (x, (y0 + y1) * 0.5, deck_z - 0.047),
                       (pitch - 0.007, y1 - y0, 0.094), col, 0.013, 'y')
        for y in (y0 + 0.28, y1 - 0.28):
            garden_box(wood_b, tea_frame, ((x0 + x1) * 0.5, y, deck_z - 0.105),
                       (x1 - x0 - 0.025, 0.14, 0.10), wood_dark, 0.016, 'x')
            for x in (x0 + 0.25, x1 - 0.25):
                bottom = ground_on(tea_frame, x, y) - 0.055
                top = deck_z - 0.109
                garden_box(stone_b, tea_frame, (x, y, (bottom + top) * 0.5),
                           (0.25, 0.25, top - bottom), stone_mid, 0.028)
    step_x, step_y = -0.62, -1.52
    step_ground = ground_on(tea_frame, step_x, step_y)
    step_top = min(deck_z - 0.04, step_ground + 0.10)
    garden_box(wood_b, tea_frame, (step_x, step_y, step_top - 0.075), (1.03, 0.44, 0.15), cedar, 0.026, 'x')

    tx, ty, table_h = 1.10, 0.46, 0.94
    garden_lathe(wood_b, tea_frame, (tx, ty, deck_z), [
        (0, 0), (0.19, 0), (0.22, 0.04), (0.18, 0.085),
        (0.10, 0.17), (0.09, table_h - 0.11), (0.14, table_h - 0.073),
    ], wood_dark, 12, 'z')
    table_r = 0.74
    top_col = mix(cedar, wood_mid, 0.44)
    garden_lathe(wood_b, tea_frame, (tx, ty, deck_z + table_h), [
        (0, -0.08), (table_r - 0.035, -0.08), (table_r, -0.052),
        (table_r, -0.022), (table_r - 0.027, 0), (0, 0),
    ], lambda p: mix(wood_dark, top_col, smoothstep(-0.081, -0.009, p.z)), 24, 'x')
    # 石凳用窄凳面和两只内收的石墩。凳下留空，腿垂在凳面外而不是踩在垫子上。
    # 尺寸与渲染端 TEA_LAYOUT.seat 同步，顶面标记供模型、接触和热区使用。
    seat_x, seat_y, seat_h = -0.99, 0.44, 0.54
    bench_w, bench_d, slab_h = 1.78, 0.76, 0.155
    bench_b = MB()
    for dx in (-0.59, 0.59):
        foot_h = seat_h - slab_h + 0.012
        garden_box(bench_b, tea_frame, (seat_x + dx, seat_y, deck_z + foot_h * 0.5),
                   (0.235, 0.49, foot_h), mix(stone_mid, stone_dark, 0.29), 0.05)
    garden_box(bench_b, tea_frame, (seat_x, seat_y, deck_z + seat_h - slab_h * 0.5),
               (bench_w, bench_d, slab_h), mix(stone_light, stone_mid, 0.28), 0.048)
    objs.append(bench_b.to_object('TeaBench', 'Stone', recalc=True, uv_scale=0.85))
    top = deck_z + table_h + 0.004
    pot_frame = tea_frame @ M((tx + 0.028, ty + 0.12, top), rot=(0, 0, -0.72))
    local = Matrix.Identity(4)
    tea_pot = MB()
    garden_lathe(tea_pot, local, (0, 0, 0), [
        (0, 0), (0.114, 0), (0.17, 0.037), (0.205, 0.104), (0.205, 0.159),
        (0.179, 0.224), (0.135, 0.250), (0.126, 0.261), (0, 0.261),
    ], lambda p: mix(celadon, rim_glaze, 0.16 + 0.48 * smoothstep(0.20, 0.265, p.z)), 22)
    garden_lathe(tea_pot, local, (0, 0, 0.258), [
        (0, 0), (0.134, 0), (0.145, 0.014), (0.121, 0.031), (0.051, 0.049), (0, 0.054),
    ], rim_glaze)
    garden_lathe(tea_pot, local, (0, 0, 0.30), [(0, 0), (0.036, 0), (0.043, 0.028), (0.025, 0.050), (0, 0.051)], celadon, 12)
    for pts, radii in [
        ([(0.151, 0, 0.108), (0.222, 0, 0.124), (0.278, 0, 0.159), (0.317, 0, 0.224), (0.347, 0, 0.247)], [0.064, 0.056, 0.046, 0.036, 0.032]),
        ([(-0.159, 0, 0.219), (-0.234, 0, 0.250), (-0.305, 0, 0.223), (-0.320, 0, 0.150),
          (-0.274, 0, 0.087), (-0.186, 0, 0.071)], [0.029] * 6),
    ]:
        v, f = tube_mesh(pts, radii, sides=10)
        tea_pot.add(v, f, color=celadon)
    pot_obj = tea_pot.to_object('TeaPot', 'TeaCeramic')
    pot_obj.matrix_world = pot_frame
    objs.append(pot_obj)
    for i, (x, y) in enumerate([(tx - 0.56, ty - 0.14), (tx + 0.37, ty - 0.20)]):
        saucer_scale = 1.22 if i == 0 else 1
        garden_lathe(plaster_b, tea_frame, (x, y, top), [(r * saucer_scale, z) for r, z in [(0, 0), (0.092, 0), (0.108, 0.018), (0, 0.025)]], rim_glaze, 16)
        active = i == 0
        cup_b = MB() if active else plaster_b
        cup_frame = tea_frame @ M((x, y, top + 0.024))
        garden_lathe(cup_b, local if active else cup_frame, (0, 0, 0), [
            (0, 0), (0.047, 0), (0.063, 0.028), (0.077, 0.088), (0.073, 0.102), (0.063, 0.100),
            (0.058, 0.082), (0.045, 0.028), (0, 0.028),
        ], lambda p: mix(celadon, rim_glaze, smoothstep(0.08, 0.10, p.z)), 20)
        if active:
            cup_obj = cup_b.to_object('TeaCup', 'TeaCeramic')
            cup_obj.matrix_world = cup_frame
            cup_obj.scale = (1.35, 1.35, 1.16)
            liquid_b = MB()
            garden_lathe(liquid_b, local, (0, 0, 0), [(0.058, 0), (0, 0)], srgb('#b77c42'), 20)
            liquid_obj = liquid_b.to_object('TeaLiquid', 'TeaLiquor')
            liquid_obj.parent = cup_obj
            liquid_obj.location.z = 0.068
            objs.extend([cup_obj, liquid_obj])

    # 完整室内沿用原有四壁、木梁；这扇门在载入时移到室内，原点是右侧铰链。
    door_b = MB()
    door_trim_b = MB()
    for i in range(6):
        garden_box(door_b, local, (-1.09 + i * 0.183, 0, 1.03), (0.178, 0.105, 1.99),
                   mix(cedar, wood_mid, 0.33 + 0.36 * _hash3(i, 7, 1)), 0.019, 'z')
    for height in (0.26, 1.80):
        garden_box(door_b, local, (-0.63, -0.059, height), (1.11, 0.054, 0.115), wood_dark, 0.022, 'x')
    garden_box(door_trim_b, local, (-1.02, -0.065, 0.98), (0.17, 0.025, 0.10), stone_dark, 0.014)
    garden_box(door_trim_b, local, (-1.06, -0.117, 0.98), (0.066, 0.07, 0.066), srgb('#bc9155'), 0.022)
    door_obj = door_b.to_object('CottageRoomDoor', 'RoomWood')
    handle_obj = door_trim_b.to_object('CottageRoomHandle', 'RoomMetal')
    handle_obj.parent = door_obj
    objs.extend([door_obj, handle_obj])

    # 保留原菜畦入口踏石；木框改由独立盆架节点替代。
    for i, (x, y) in enumerate([(-4.86, -1.53), (-4.76, -1.16), (-4.67, -0.79)]):
        add_stone_blob(x, y, terrain_height(x, y) + 0.012, 0.22, 0.15, 0.059,
                       81.4 + i, rot=0.26, mossy=0.22, tone=0.64)

    # 前缘挑出三处短岩脊，斜切面压住草皮边。顶面的石层与下方岩壁相接。
    for a, radius, rise in [(-2.46, 0.63, 0.15), (-1.38, 0.68, 0.18), (-0.55, 0.56, 0.14)]:
        for i in range(3):
            angle = a + (i - 1) * 0.097
            r = boundary_radius(angle) - 0.19 - i * 0.065
            x, y = r * math.cos(angle), r * math.sin(angle)
            z = terrain_height(x, y) - 0.17 - 0.05 * (i % 2)
            size = radius * (0.62 if i != 1 else 1.0)
            verts, colors = [], []
            for level, (height, spread, tint) in enumerate([(-0.22, 0.67, 0.04), (-0.10, 1, 0.24),
                                                             (rise, 0.89, 0.45), (rise + 0.04, 0.64, 0.8)]):
                for k in range(8):
                    spin = k * math.tau / 8
                    jag = 0.88 + 0.25 * _hash3(k, angle, 49.1)
                    along = math.cos(spin) * jag * size * spread
                    across = math.sin(spin) * jag * size * spread * 0.51
                    drop = -0.16 * along + 0.18 * across + 0.051 * math.sin(spin + i)
                    verts.append((along + 0.04 * level, across - 0.045 * level, height + drop))
                    colors.append(mix(rock_b, rock_a, tint * (0.83 + 0.17 * math.sin(spin))))
            faces = [(8 * j + k, 8 * j + (k + 1) % 8, 8 * (j + 1) + (k + 1) % 8, 8 * (j + 1) + k)
                     for j in range(3) for k in range(8)]
            faces.extend([tuple(reversed(range(8))), tuple(range(24, 32))])
            under.add(verts, faces, colors=colors, matrix=M((x, y, z), rot=(0, 0, angle + math.pi * 0.5)))
    # 岩脊与岩壁必须一起出现在同一个网格，以保持材质和遮挡协议。
    under_obj = under.to_object('UnderRock', 'UnderRock', recalc=True, uv_scale=0.3)

    # 三盏下照的矮灯从信箱、桥头延续到茶座；小屋仍用自己的窗光。
    path_lamp_positions = []
    for x, y in [(-2.86, -2.32), (0.07, -1.15), (4.48, -0.45)]:
        z = terrain_height(x, y) + 0.02
        lantern_base = Matrix.Translation((x, y, z))
        path_lamp_positions.append((x, y, z + 0.36))
        profile = [(0, 0), (0.114, 0), (0.114, 0.04), (0.067, 0.075), (0.043, 0.27), (0.071, 0.32), (0, 0.32)]
        v, f, _ = lathe_mesh(profile, seg=18)
        metal_b.add(v, f, color=srgb('#645747'), matrix=lantern_base)
        v, f, _ = lathe_mesh([(0.063, 0.31), (0.078, 0.33), (0.078, 0.437), (0.063, 0.45)], seg=18)
        lantern_glow_b.add(v, f, color=srgb('#ffe1a0'), matrix=lantern_base)
        v, f, _ = lathe_mesh([(0, 0.434), (0.115, 0.434), (0.113, 0.462), (0.027, 0.51), (0, 0.517)], seg=18)
        metal_b.add(v, f, color=srgb('#84715a'), matrix=lantern_base)

    # ── objects ──
    # 每个材质一张贴图的平铺尺度（UV 盒投影：世界单位 × uv_scale）。
    uv_scales = {
        'Bark': 1.1, 'Pines': 0.55, 'RoundCanopy': 0.5, 'Bushes': 0.75, 'Grass': 1.4,
        'Flowers': 1.0, 'Stone': 0.85, 'Wood': 1.15, 'Roof': 1.0, 'Plaster': 0.85,
        'WindowGlow': 1.0, 'LanternGlow': 1.0, 'Metal': 1.4, 'Mushrooms': 1.6, 'Water': 1.0,
    }
    for builder, name, mat, recalc in [
        (bark_b, 'Bark', 'Bark', False),
        (pine_b, 'Pines', 'FoliagePine', False),
        (round_b, 'RoundCanopy', 'FoliageRound', False),
        (bush_b, 'Bushes', 'FoliageBush', False),
        (grass_b, 'Grass', 'Grass', False),
        (flowers_b, 'Flowers', 'Flowers', False),
        (stone_b, 'Stone', 'Stone', True),
        (wood_b, 'Wood', 'Wood', True),
        (roof_b, 'Roof', 'Roof', False),
        (plaster_b, 'Plaster', 'Plaster', False),
        (window_b, 'WindowGlow', 'WindowGlow', False),
        (lantern_glow_b, 'LanternGlow', 'LanternGlow', False),
        (metal_b, 'Metal', 'Metal', True),
        (mushroom_b, 'Mushrooms', 'Mushroom', False),
        (water_b, 'Water', 'Water', False),
    ]:
        if not builder.empty():
            objs.append(builder.to_object(name, mat, recalc=recalc and name not in ('Roof', 'Wood'), uv_scale=uv_scales.get(name, 1.0)))
    objs.append(terrain_obj)
    objs.append(under_obj)
    objs.extend(koi_objs)

    # markers (empties) for lights, smoke and placing things in the web scene
    def marker(name, pos, matrix=None):
        obj = bpy.data.objects.new(name, None)
        obj.empty_display_size = 0.2
        local = matrix @ Vector(pos) if matrix is not None else Vector(pos)
        obj.location = local
        bpy.context.scene.collection.objects.link(obj)
        markers.append(obj)
        return obj

    marker('MarkerCharacter', (CHAR_POS[0], CHAR_POS[1], terrain_height(*CHAR_POS)))
    marker('MarkerWindow', (0.5, -0.95, 0.98), house_M)
    marker('MarkerChimney', (0.56, 0.36, 3.05), house_M)
    marker('MarkerLantern', lantern_marker_pos)
    marker('MarkerWater', (wx, wy, WATER_Z))
    marker('MarkerHouseDoor', (-0.32, -1.08, 0.0), house_M)
    # 动态门、交互热区和方块版小屋共用这套局部坐标，随房屋整体放大。
    marker('MarkerHouseFrame', (0, 0, 0)).matrix_world = house_M
    marker('MarkerTeaTerrace', (0, 0, 0)).matrix_world = tea_frame
    marker('MarkerTeaDeck', (0, 0, deck_z), tea_frame)
    marker('MarkerTeaSeat', (seat_x, seat_y, deck_z + seat_h), tea_frame)
    marker('MarkerHerbGarden', (0, 0, 0)).matrix_world = herb_frame
    marker('MarkerLamp', (3.1, -3.05, terrain_height(3.1, -3.05)))
    marker('MarkerGrove', (-2.0, -3.6, terrain_height(-2.0, -3.6)))

    for i, position in enumerate(path_lamp_positions, 1):
        marker(f'MarkerPathLamp{i}', position)

    return objs, markers


# ── the cloud-sea Kunpeng ────────────────────────────────────────────────────────

def build_kunpeng():
    """驮着小岛在云海里游荡的鲲鹏（《庄子·逍遥游》：北冥有鱼，其名为鲲；化而为鸟，其名为鹏；
    鹏之背，不知其几千里也；怒而飞，其翼若垂天之云；背若泰山，翼若垂天之云）。

    它不只是「一条大鱼」，而是「鲲化为鹏」的那一刻：深墨色的鱼龙之身驮着一座山（小岛和背上的岩峰
    是连在一起的同一座泰山），肩侧长出一对高高扬起、层层叠叠的羽翼（垂天之云），头上有龙角与
    飘须，尾后拖着几缕长长的凤尾羽带。颜色压深：墨蓝、深青、古铜金与幽玉色，背脊的岩甲、青苔、
    草芽、树根直接复用岛底岩、草地、树皮的材质，所以小岛像是从它背上的山里长出来的。

    建模坐标直接用岛坐标（头朝 +x，Z 向上，原点就是岛心）。整只挂在空物体 Kun 下：网页里
    「岛 + 鲲鹏」由同一个父级带着在云海里游动，翼、尾、鳍、冠、须各自摆动，夜里星点亮起。"""
    objs = []

    # ── 身体轮廓：x、半宽、背顶 z、腹底 z（更长、更深墨的鱼龙身，背顶依然托着岛底）──────────
    prof = [
        (19.6, 0.46, -3.38, -4.12),
        (19.1, 1.10, -2.97, -4.65),
        (18.2, 2.03, -2.49, -5.15),
        (17.0, 3.01, -2.11, -5.69),
        (15.4, 4.83, -1.48, -6.35),
        (13.4, 5.68, -1.12, -6.72),
        (11.0, 6.3, -1.0, -6.88),
        (8.4, 6.8, -1.0, -6.96),
        (5.4, 7.2, -1.06, -7.02),
        (2.0, 7.5, -1.12, -7.04),
        (-1.6, 7.55, -1.14, -7.02),
        (-5.0, 7.25, -1.18, -6.92),
        (-8.0, 6.45, -1.32, -6.68),
        (-10.8, 5.25, -1.62, -6.24),
        (-13.2, 3.85, -2.15, -5.6),
        (-15.0, 2.65, -2.75, -4.95),
        (-16.3, 1.7, -3.2, -4.5),
        (-17.2, 1.05, -3.5, -4.18),
    ]

    def kun_at(x):
        """(半宽, 背顶 z, 腹底 z)：沿身体方向用 Catmull-Rom 插值，轮廓才圆滑。"""
        if x >= prof[0][0]:
            return prof[0][1], prof[0][2], prof[0][3]
        if x <= prof[-1][0]:
            return prof[-1][1], prof[-1][2], prof[-1][3]
        for i in range(len(prof) - 1):
            if prof[i + 1][0] <= x <= prof[i][0]:
                p1, p2 = prof[i], prof[i + 1]
                p0 = prof[i - 1] if i > 0 else p1
                p3 = prof[i + 2] if i + 2 < len(prof) else p2
                t = (p1[0] - x) / (p1[0] - p2[0])

                def cr(k):
                    a, b, c, d = p0[k], p1[k], p2[k], p3[k]
                    return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)

                hw = max(0.06, cr(1))
                zt = cr(2)
                zb = cr(3)
                if zb > zt - 0.2:
                    zt, zb = zb + 0.2, zb
                return hw, zt, zb
        return prof[-1][1], prof[-1][2], prof[-1][3]

    # 横截面参数：y = hw·|sin a|^0.92，顶面 z = zc + ht·cos^0.62 a（宽而平的背），腹面圆一点。
    def super_ring(x, hw, zt, zb, seg):
        zc = 0.5 * (zt + zb)
        ht = zt - zc
        hb = zc - zb
        pts = []
        for k in range(seg):
            a = (k / seg) * math.tau
            sy = math.sin(a)
            cz = math.cos(a)
            y = hw * (abs(sy) ** 0.92) * (1 if sy >= 0 else -1)
            z = zc + ht * (cz ** 0.62) if cz >= 0 else zc - hb * ((-cz) ** 0.9)
            pts.append(Vector((x, y, z)))
        return pts

    def ring_point(x, a):
        hw, zt, zb = kun_at(clamp(x, prof[-1][0], prof[0][0]))
        zc = 0.5 * (zt + zb)
        ht = zt - zc
        hb = zc - zb
        sy = math.sin(a)
        cz = math.cos(a)
        y = hw * (abs(sy) ** 0.92) * (1 if sy >= 0 else -1)
        z = zc + ht * (cz ** 0.62) if cz >= 0 else zc - hb * ((-cz) ** 0.9)
        return Vector((x, y, z))

    def kun_top_at(x, y):
        hw, zt, zb = kun_at(x)
        zc = 0.5 * (zt + zb)
        ht = zt - zc
        yn = clamp(abs(y) / max(hw, 1e-4), 0.0, 1.0)
        sa = min(1.0, yn ** (1 / 0.92))
        ca = math.sqrt(max(0.0, 1.0 - sa * sa))
        return zc + ht * (ca ** 0.62)

    def kun_surface_y(x, z):
        hw, zt, zb = kun_at(x)
        zc = 0.5 * (zt + zb)
        ht = zt - zc
        hb = zc - zb
        if z >= zc:
            cn = clamp((z - zc) / max(ht, 1e-4), 0.0, 1.0)
            ca = cn ** (1 / 0.62)
        else:
            cn = clamp((zc - z) / max(hb, 1e-4), 0.0, 1.0)
            ca = cn ** (1 / 0.9)
        sa = math.sqrt(max(0.0, 1.0 - ca * ca))
        return hw * (sa ** 0.92)

    # ── 配色：压深的墨蓝 / 深青 / 古铜金 / 幽玉色 ───────────────────────────────────
    ink_deep, ink_mid, ink_teal = srgb('#101e35'), srgb('#213f5d'), srgb('#365e6e')
    belly_dark, belly_light = srgb('#6d91a1'), srgb('#c0d4cd')
    gold, gold_light = srgb('#b08a4c'), srgb('#e8c886')
    jade, jade_light = srgb('#4aa89f'), srgb('#a2ecdf')
    fin_deep, fin_mid, fin_tip, fin_edge = srgb('#142740'), srgb('#2c4968'), srgb('#578899'), srgb('#bed0c7')
    rock_a, rock_b, rock_c, rock_warm = srgb('#879696'), srgb('#5b7077'), srgb('#344a5c'), srgb('#ac9c88')
    moss_dark, moss_mid, moss_light, soil = srgb('#3f6b36'), srgb('#6b9646'), srgb('#9cba5c'), srgb('#5a4334')
    bark_dark, bark_light = srgb('#3a2a1c'), srgb('#6e5038')

    # ── 背上的「泰山」：岛根岩甲的范围（比上一版更大更陡，背上是一圈山峰）──────────────
    SADDLE_X, SADDLE_Y = 1.06, 0.94

    def saddle_R(a):
        return 6.65 + 0.8 * math.sin(2 * a + 0.7) + 0.55 * math.sin(3 * a + 2.1) + 0.35 * math.sin(5 * a + 0.3) + 0.2 * math.sin(7 * a + 1.3) + 4.15 * island_flare(a)

    def saddle_inner(a):
        return 3.1 + 0.2 * math.sin(4 * a + 0.5) + 0.12 * math.sin(7 * a + 1.9)

    def saddle_xy(a, r):
        x = math.cos(a) * r * SADDLE_X
        y = math.sin(a) * r * SADDLE_Y
        hw, _, _ = kun_at(x)
        y = clamp(y, -hw * 0.93, hw * 0.93)
        return x, y

    def rock_radial(x, y):
        return math.sqrt((x / SADDLE_X) ** 2 + (y / SADDLE_Y) ** 2), math.atan2(y / SADDLE_Y, x / SADDLE_X)

    # 墨蓝背与缎面青灰腹之间用一条连续的起伏边界转色。
    def kun_skin_color(x, y, z):
        _, top, bottom = kun_at(x)
        zn = (2 * z - top - bottom) / max(1e-4, top - bottom)
        divide = -0.43 + 0.12 * math.sin(x * 0.265 + 1.3)
        belly = 1 - smoothstep(divide - 0.12, divide + 0.055, zn)
        col = mix(ink_deep, ink_mid, 1 - smoothstep(-0.16, 0.97, zn))
        col = mix(col, ink_teal, smoothstep(0.52, 0.92, 1 - abs(zn + 0.22)) * 0.44)
        stripe = 1 - smoothstep(0.019, 0.058, abs(zn - divide - 0.12))
        col = mix(col, jade, stripe * smoothstep(17.6, 11.6, x) * 0.18)
        rho, angle = rock_radial(x, y)
        stone = smoothstep(saddle_R(angle) + 0.25, saddle_inner(angle), rho) * smoothstep(0.39, 0.94, zn)
        col = mix(col, rock_b, 0.76 * stone)
        return mix(col, mix(belly_dark, belly_light, smoothstep(-0.34, -1.0, zn)), belly)

    # ── 身体 ──────────────────────────────────────────────────────────────────
    body_mb = MB()
    seg = 48
    xs = []
    for i in range(len(prof) - 1):
        x0 = prof[i][0]
        x1 = prof[i + 1][0]
        n = max(2, int(round((x0 - x1) / (0.23 if x0 > 13.4 else 0.5))))
        for j in range(n):
            xs.append(x0 + (x1 - x0) * (j / n))
    xs.append(prof[-1][0])
    kv, kf, kc = [], [], []
    rings = []
    for x in xs:
        hw, zt, zb = kun_at(x)
        ring = []
        for p in super_ring(x, hw, zt, zb, seg):
            ring.append(len(kv))
            kv.append(p)
            kc.append(kun_skin_color(p.x, p.y, p.z))
        rings.append(ring)
    nose = len(kv)
    kv.append(Vector((19.84, 0.0, -3.84)))
    kc.append(mix(ink_mid, ink_teal, 0.4))
    tail_end = len(kv)
    kv.append(Vector((-17.35, 0.0, -3.85)))
    kc.append(ink_mid)
    for k in range(seg):
        kf.append((nose, rings[0][k], rings[0][(k + 1) % seg]))
        kf.append((tail_end, rings[-1][(k + 1) % seg], rings[-1][k]))
    for i in range(len(rings) - 1):
        A, B = rings[i], rings[i + 1]
        for k in range(seg):
            kf.append((A[k], B[k], B[(k + 1) % seg], A[(k + 1) % seg]))
    body_mb.add(kv, [face[::-1] for face in kf], colors=kc)

    # 吻侧的闭合线贴着上下颌，向眼下逐渐收细。
    for side in (1, -1):
        pts, radii = [], []
        for i in range(23):
            t = i / 22
            x = 19.6 - 6.25 * t
            _, zt, zb = kun_at(x)
            z = (zt + zb) * 0.5 - 0.25 - 0.54 * math.sin(math.pi * t * 0.85) + 0.27 * t ** 3
            y = kun_surface_y(x, z) - 0.025
            pts.append(Vector((x, side * y, z)))
            radii.append(0.026 + 0.069 * math.sin(math.pi * t) ** 0.65)
        mv, mf = tube_mesh(pts, radii, sides=8)
        body_mb.add(mv, mf, color=srgb('#06111c'))

    # 眉骨的边缘埋入鱼身，中间逐渐隆起，连到向前收窄的鼻梁。
    for side in (1, -1):
        verts, colors = [], []
        for i in range(19):
            t = i / 18
            x = 17.15 - 4.0 * t
            arc = math.sin(math.pi * t)
            _, top, _ = kun_at(x)
            center_z = top - 0.42 - 0.14 * arc
            for j in range(9):
                across = j / 4 - 1
                z = center_z + across * (0.11 + 0.32 * arc)
                lift = 0.46 * arc ** 0.8 * (1 - across ** 2) ** 1.6
                y = side * (kun_surface_y(x, z) + lift - 0.04)
                verts.append(Vector((x, y, z)))
                color = kun_skin_color(x, y, z)
                colors.append(mix(color, ink_teal, lift * (0.35 + 0.3 * across)))
        body_mb.add(verts, grid_faces(19, 9, flip=side < 0), colors=colors)

        # 两道鳃缝从颊后向肩收拢，深色随端部淡出。
        for index in range(2):
            gill_v, gill_c = [], []
            for i in range(19):
                t = i / 18
                fade = math.sin(math.pi * t) ** 0.85
                x = 12.8 - index * 0.66 - 0.86 * t - 0.42 * math.sin(math.pi * t)
                z = -3.28 - 2.3 * t + index * 0.12
                for edge in (-1, 0, 1):
                    px = x + edge * (0.02 + 0.083 * fade)
                    y = side * (kun_surface_y(px, z) + 0.021)
                    gill_v.append(Vector((px, y, z)))
                    contrast = (0.42 if edge == 0 else 0.0) * fade
                    gill_c.append(mix(kun_skin_color(px, y, z), ink_deep, contrast))
            body_mb.add(gill_v, grid_faces(19, 3, flip=side > 0), colors=gill_c)

    # 颌下几缕短鬃（鲶须一样的短须根）
    for side in (1, -1):
        for k, (bx, bz, bl) in enumerate([(15.6, -5.55, 1.3), (14.6, -5.85, 1.1)]):
            pts = []
            for i in range(5):
                u = i / 4
                x = bx - 1.4 * u - k * 0.3 * u
                z = bz - bl * u * 0.5
                y = kun_surface_y(x, z) + 0.06
                pts.append(Vector((x, side * y, z)))
            radii = [0.12 * (1 - 0.7 * (i / 4)) + 0.03 for i in range(5)]
            sv, sf = tube_mesh(pts, radii, sides=6)
            body_mb.add(sv, sf, color=mix(ink_mid, ink_teal, 0.4))

    # 鼻孔：吻部顶上的一对小凹点
    for side in (1, -1):
        nx, ny = 18.56, side * 0.77
        nz = kun_top_at(nx, ny)
        slope = (kun_top_at(nx + 0.06, ny) - kun_top_at(nx - 0.06, ny)) / 0.12
        slope_y = (kun_top_at(nx, ny + 0.06) - kun_top_at(nx, ny - 0.06)) / 0.12
        normal = Vector((-slope, -slope_y, 1)).normalized()
        rotation = Vector((0, 0, 1)).rotation_difference(normal).to_matrix().to_4x4()
        origin = Vector((nx, ny, nz)) - normal * 0.015
        gv, gf = ico_mesh(1)
        matrix = Matrix.Translation(origin) @ rotation @ M(rot=(0, 0, -side * 0.48), scale=(0.25, 0.105, 0.048))
        body_mb.add(gv, gf, color=srgb('#08131f'), matrix=matrix)

    body_obj = body_mb.to_object('KunBody', 'Kun')

    # ── 眼睛：修长的杏眼 + 发光的琥珀色虹膜 + 竖瞳（比黑豆眼更沉静神秘）─────────────────
    eye_mb, glint_mb = MB(), MB()
    eye_x, eye_z = 14.75, -2.5
    ey = kun_surface_y(eye_x, eye_z)
    ev, ef = sphere_mesh(24, 14)
    for side in (1, -1):
        # 眼眶
        eye_mb.add(ev, ef, color=srgb('#04090f'), matrix=M((eye_x, side * (ey - 0.07), eye_z), rot=(0, 0.22, 0), scale=(0.82, 0.22, 0.38)))
        # 琥珀色虹膜（发光材质）
        g1, f1 = sphere_mesh(18, 10)
        glint_mb.add(g1, f1, color=srgb('#eeb770'), matrix=M((eye_x + 0.07, side * (ey + 0.1), eye_z + 0.01), rot=(0, 0.22, 0), scale=(0.34, 0.1, 0.25)))
        # 竖瞳
        eye_mb.add(ev, ef, color=srgb('#03060a'), matrix=M((eye_x + 0.06, side * (ey + 0.175), eye_z + 0.01), scale=(0.075, 0.04, 0.215)))
        # 一点高光
        g2, f2 = sphere_mesh(10, 6)
        glint_mb.add(g2, f2, color=(1, 1, 1), matrix=M((eye_x + 0.17, side * (ey + 0.185), eye_z + 0.13), scale=(0.065, 0.032, 0.065)))
    eye_obj = eye_mb.to_object('KunEye', 'KunEye')
    glint_obj = glint_mb.to_object('KunEyeLight', 'KunEyeLight')

    # ── 通用的薄片鱼鳍：两条曲线（前缘、后缘）之间铺一张有厚度的曲面 ──────────────
    def add_fin(mb, lead_fn, trail_fn, color_fn, ns=28, nt=12, thick_fn=None, normal_fn=None, camber_fn=None, close_root=True):
        top_idx, bot_idx = [], []
        verts, cols, faces = [], [], []
        for i in range(ns + 1):
            s = i / ns
            L = lead_fn(s)
            T = trail_fn(s)
            row_t, row_b = [], []
            for j in range(nt + 1):
                t = j / nt
                C = L.lerp(T, t)
                nrm = normal_fn(s, t) if normal_fn else Vector((0, 0, 1))
                th = thick_fn(s, t) if thick_fn else (0.11 * ((1 - s) ** 0.8) + 0.02) * ((1 - t) ** 1.4) + 0.016
                if camber_fn:
                    C = C + nrm * camber_fn(s, t)
                pt = C + nrm * th
                pb = C - nrm * th
                row_t.append(len(verts))
                verts.append(pt)
                cols.append(color_fn(s, t, True, pt))
                row_b.append(len(verts))
                verts.append(pb)
                cols.append(color_fn(s, t, False, pb))
            top_idx.append(row_t)
            bot_idx.append(row_b)

        def quad(a, b, c, d):
            faces.append((a, b, c, d))

        for i in range(ns):
            for j in range(nt):
                quad(top_idx[i][j], top_idx[i + 1][j], top_idx[i + 1][j + 1], top_idx[i][j + 1])
                quad(bot_idx[i][j], bot_idx[i][j + 1], bot_idx[i + 1][j + 1], bot_idx[i + 1][j])
        for i in range(ns):
            quad(top_idx[i][0], bot_idx[i][0], bot_idx[i + 1][0], top_idx[i + 1][0])
            quad(top_idx[i][nt], top_idx[i + 1][nt], bot_idx[i + 1][nt], bot_idx[i][nt])
        for j in range(nt):
            quad(top_idx[ns][j], top_idx[ns][j + 1], bot_idx[ns][j + 1], bot_idx[ns][j])
            if close_root:
                quad(top_idx[0][j], bot_idx[0][j], bot_idx[0][j + 1], top_idx[0][j + 1])
        return mb.add(verts, faces, colors=cols)

    # 羽片 / 飘带：从 root 沿 direction 伸出，长度中段最宽、末端收尖，可以带弧度
    def add_feather(mb, root, direction, length, width, normal, color_fn, curve=None, ns=18, nt=8, thick_scale=1.0, pointed=False):
        d = Vector(direction).normalized()
        n = Vector(normal).normalized()
        side_v = d.cross(n).normalized()

        def center(u):
            p = Vector(root) + d * (length * u)
            if curve is not None:
                p = p + curve(u)
            return p

        def width_at(u):
            if pointed:
                fullness = 0.28 + 0.72 * math.sin(math.pi * (0.08 + 0.88 * u)) ** 0.72
                return width * fullness * (1 - 0.83 * u ** 6) + 0.015
            return width * (math.sin(math.pi * (0.06 + 0.88 * u)) ** 0.72) + 0.025

        def lead(u):
            return center(u) + side_v * (width_at(u) * 0.5)

        def trail(u):
            return center(u) - side_v * (width_at(u) * 0.5)

        def thick(s, t):
            vane = math.sin(math.pi * t) ** 0.7
            shaft_height = 0.052 if pointed else 0.11
            return (0.082 * thick_scale * vane + shaft_height * math.exp(-((t - 0.5) / 0.13) ** 2)) * (1 - 0.8 * s) + 0.012

        add_fin(mb, lead, trail, color_fn, ns=ns, nt=nt, normal_fn=lambda s, t: n, thick_fn=thick, camber_fn=lambda s, t: 0.1 * (1 - s) * math.sin(math.pi * t), close_root=True)

    # 羽片颜色：墨蓝 → 深青 → 淡青玉，中央羽轴一点古铜金，边缘压暗
    def feather_color(s, t, up, p, tip_mix=1.0, shaft_mix=0.36, phase=0.0):
        col = mix(fin_deep, fin_mid, smoothstep(0.0, 0.55, s))
        col = mix(col, fin_tip, smoothstep(0.48, 0.96, s) * 0.62 * tip_mix)
        col = mix(col, fin_edge, smoothstep(0.86, 1.0, s) * 0.24 * tip_mix)
        shaft = math.exp(-((t - 0.5) / 0.085) ** 2) * (1 - smoothstep(0.76, 1.0, s))
        edge = smoothstep(0.27, 0.5, abs(t - 0.5))
        col = mix(col, gold, shaft * shaft_mix)
        spread = abs(t - 0.5)
        barb = math.cos(math.tau * (s * 9.3 - spread * 2.15 + math.sin(s * 3 + phase) * 0.08))
        vane_strength = smoothstep(0.04, 0.18, spread) * smoothstep(0.04, 0.48, s) * (1 - smoothstep(0.86, 1, s))
        col = mix(col, fin_edge, edge * smoothstep(0.15, 0.94, s) * 0.10)
        col = tuple(c * (1.0 + 0.07 * shaft + barb * 0.10 * vane_strength) for c in col)
        if not up:
            col = tuple(min(1.0, c * 1.06) for c in col)
        var = 0.98 + 0.04 * fbm(p.x * 0.7 + phase, p.y * 0.7, p.z * 0.7)
        return tuple(c * var for c in col)

    # 翼面 / 尾鳍颜色：深墨蓝底、古铜色前缘、淡青玉后缘，顺着鳍条的明暗细纹
    def fin_color(s, t, up, p, rays=10.0, phase=0.0, tip0=0.5, tip_mix=0.8, gold_edge=0.5):
        base_top = mix(fin_deep, fin_mid, smoothstep(0.05, 0.6, s) * 0.9)
        base_top = mix(base_top, fin_tip, smoothstep(tip0, 1.0, s) * 0.46 * tip_mix)
        ray = 0.5 + 0.5 * math.sin(t * math.pi * rays + s * 5.0 + phase)
        if up:
            col = base_top
            col = mix(col, fin_edge, smoothstep(0.9, 1.0, t) * 0.16)
            col = mix(col, fin_edge, smoothstep(0.9, 1.0, s) * 0.22)
            col = tuple(c * (0.8 + 0.2 * ray) for c in col)
        else:
            col = mix(mix(fin_deep, fin_mid, 0.75), fin_tip, smoothstep(0.25, 1.0, s) * 0.42 * tip_mix)
            col = tuple(c * (0.84 + 0.16 * ray) for c in col)
        # 前缘一条古铜色的勾边
        col = mix(col, gold, smoothstep(0.1, 0.0, t) * gold_edge)
        col = mix(col, fin_deep, smoothstep(0.22, 0.1, t) * 0.4)
        var = 0.92 + 0.16 * fbm(p.x * 0.6 + 1, p.y * 0.6, p.z * 0.6)
        return tuple(c * var for c in col)

    def glow_spots(mb, pts, sizes, colors=None):
        for i, p in enumerate(pts):
            r = sizes[i % len(sizes)] if isinstance(sizes, (list, tuple)) else sizes
            col = colors[i % len(colors)] if colors else srgb('#c9fff2')
            gv, gf = ico_mesh(1)
            mb.add(gv, gf, colors=[tuple(c * (0.85 + 0.25 * fbm(p.x * 2 + i, p.y * 2, p.z * 2)) for c in col)] * len(gv), matrix=M(p, scale=(r, r, r)))

    # ── 一对大翼：高高扬起、层层叠叠的羽翼（翼若垂天之云）──────────────────────────
    def wing_fns(side):
        def lead(s):
            # 翼肩向前鼓出，到腕部再后掠，外侧飞羽延续这一段弧线。
            lx = 6.4 - 5.7 * s - 11.8 * s ** 2.65 + 3.15 * math.sin(math.pi * s)
            ly = side * (4.9 + 9.8 * s)
            lz = -3.8 + 0.9 * s + 0.36 * math.sin(math.pi * s)
            return Vector((lx, ly, lz))

        def trail(s):
            L = lead(s)
            chord = 1.65 + 5.55 * (1 - s ** 1.33)
            tx = L.x - chord * 0.95
            ty = L.y + side * (0.56 * s + chord * (0.09 + 0.23 * s))
            tz = L.z - chord * 0.36 - 0.2 * math.sin(math.pi * s)
            return Vector((tx, ty, tz))

        return lead, trail

    def build_wing(side, tag):
        lead, trail = wing_fns(side)

        def wing_normal(s):
            # 翼面在这一站的法线：让羽片大致贴着翼面铺开，而不是水平摊着（从斜前方看才看得到羽面）
            e = 0.01
            du = lead(min(1.0, s + e)) - lead(max(0.0, s - e))
            dv = trail(s) - lead(s)
            n = du.cross(dv)
            if n.length < 1e-6:
                return Vector((-0.08, 0.3 * side, 0.95)).normalized()
            n.normalize()
            if n.z < 0:
                n = -n
            # 掺一点朝上的分量，让羽面有一点自然的迎风角度
            n = (n * 0.72 + Vector((0, 0, 1)) * 0.28).normalized()
            return n

        def thick(s, t):
            # 最大厚度落在前缘内侧。前后两层曲面在边缘收窄，翼肩的高光顺弧面过渡。
            chord_profile = math.sin(math.pi * t) ** 0.65 * (1 - t) ** 2.4
            return (1.18 * ((1 - s) ** 0.85) + 0.10) * chord_profile + 0.026

        def camber(s, t):
            return 0.60 * ((1 - s) ** 1.05) * math.sin(math.pi * t)

        def wing_skin(s, t, _up, _p):
            base = mix(fin_deep, fin_mid, 0.24 + 0.45 * smoothstep(0.08, 0.86, s))
            base = mix(base, fin_tip, 0.16 * smoothstep(0.44, 0.98, s) * smoothstep(0.0, 0.72, t))
            return mix(base, gold, 0.075 * (1 - smoothstep(0.02, 0.24, t)))

        mb = MB()
        add_fin(mb, lead, trail, wing_skin,
                ns=40, nt=18, thick_fn=thick, camber_fn=camber, normal_fn=lambda s, t: wing_normal(s))
        # 次级飞羽和覆羽。覆羽嵌在宽厚的翼肩，接住伸出翼面的长羽。
        for i in range(8):
            fraction = i / 7
            s0 = 0.04 + 0.45 * fraction
            L = lead(s0)
            T = trail(s0)
            normal = wing_normal(s0)
            direction = Vector((-0.94, side * (0.07 + 0.18 * fraction), -0.25 - 0.08 * (1 - fraction)))
            curve = lambda u: Vector((0.3 * math.sin(math.pi * u), side * 0.2 * u * u, -0.75 * u * u))
            color = lambda s, t, up, p, i=i: feather_color(s, t, up, p, tip_mix=0.63, shaft_mix=0.17, phase=i * 0.7)
            add_feather(mb, L.lerp(T, 0.71), direction, 3.2 + 2.4 * fraction, 1.85 + 0.42 * fraction, normal, color,
                        curve=curve, ns=14, nt=8, thick_scale=0.72, pointed=True)
            start = L.lerp(T, 0.30) + normal * (camber(s0, 0.30) + thick(s0, 0.30) - 0.05)
            add_feather(mb, start, (T - L).normalized() + normal * 0.08, 2.60 - 0.35 * fraction,
                        1.58 - 0.35 * fraction, normal, color, ns=10, nt=6, thick_scale=0.6, pointed=True)

        # 翼腕铺较短的覆羽，由翼肩往外跟随飞羽方向，伸展时能读出前后两排。
        for i in range(11):
            fraction = i / 10
            s0 = 0.20 + 0.73 * fraction
            L, T = lead(s0), trail(s0)
            normal = wing_normal(s0)
            chord = T - L
            start = L.lerp(T, 0.32) + normal * (camber(s0, 0.32) + thick(s0, 0.32) - 0.05)
            direction = chord.normalized() + Vector((-0.34, side * fraction * 0.38, -0.08))
            color = lambda s, t, up, p, i=i: feather_color(s, t, up, p, tip_mix=0.52, shaft_mix=0.11, phase=i * 0.62)
            add_feather(mb, start, direction, 1.52 + chord.length * 0.21, 1.0 - 0.16 * fraction,
                        normal, color, ns=15, nt=6, pointed=True)

        # 外翼各羽逐渐转向翼外。星点跟着同一条羽轴曲线取样。
        primary_tips = []
        for i in range(10):
            fraction = i / 9
            s0 = 0.41 + 0.57 * fraction
            L = lead(s0)
            T = trail(s0)
            normal = wing_normal(s0)
            root = L.lerp(T, 0.65)
            direction = Vector((-0.96 + 0.25 * fraction, side * (0.27 + 0.43 * fraction), -0.28 + 0.13 * fraction)).normalized()
            length = 5.4 + 2.95 * math.sin(math.pi * fraction * 0.78) + 0.12 * math.sin(i * 1.8)
            width = 2.72 - 0.45 * fraction

            def curve(u, fraction=fraction):
                return Vector((0.55 * math.sin(math.pi * u) - 0.38 * u ** 2,
                               side * (0.28 - 0.56 * fraction) * u ** 2, -0.9 * u ** 2))

            color = lambda s, t, up, p, i=i: feather_color(s, t, up, p, tip_mix=1.0, shaft_mix=0.19, phase=i * 0.68)
            add_feather(mb, root, direction, length, width, normal, color,
                        curve=curve, ns=30, nt=10, thick_scale=0.75, pointed=True)
            u = 0.90
            primary_tips.append(root + direction * (length * u) + curve(u) + normal * 0.09)
        root_pivot = Vector((6.2, side * 5.6, -3.9))
        wing_obj = mb.to_object('KunWing' + tag, 'KunFin', pivot=root_pivot, recalc=True)
        # 翼缘与羽尖的星光
        gmb = MB()
        pts, sizes = [], []
        for i in range(14):
            s = 0.12 + 0.84 * (i / 13)
            t = 0.07
            C = lead(s).lerp(trail(s), t) + wing_normal(s) * (thick(s, t) + camber(s, t) + 0.02)
            pts.append(C)
            sizes.append(0.09 + 0.07 * ((i * 0.37) % 1))
        for i, tip in enumerate(primary_tips):
            pts.append(tip)
            sizes.append(0.065 + 0.055 * ((i * 0.53) % 1))
        glow_spots(gmb, pts, sizes, [srgb('#d6fbff'), srgb('#b8f3ff'), srgb('#ccfff0')])
        glow_obj = gmb.to_object('KunWingGlow' + tag, 'KunGlow', pivot=root_pivot)
        return wing_obj, glow_obj

    wing_r, wing_glow_r = build_wing(1, 'R')
    wing_l, wing_glow_l = build_wing(-1, 'L')

    # ── 一对小腹鳍 ─────────────────────────────────────────────────────────────
    def build_pelvic(side, tag):
        def lead(s):
            x = -2.2 - 4.6 * s
            y = side * (5.6 + 3.4 * (s ** 0.95))
            z = -5.95 - 1.3 * (s ** 1.1) + 0.35 * math.sin(math.pi * s)
            return Vector((x, y, z))

        def trail(s):
            L = lead(s)
            chord = 2.6 * (1 - 0.72 * s)
            if s > 0.3:
                chord *= 1 - 0.1 * (0.5 + 0.5 * math.cos((s - 0.3) * 4.5 * math.tau))
            return Vector((L.x - chord * 0.85, L.y + side * 0.25 * s, L.z - chord * 0.22))

        mb = MB()
        add_fin(mb, lead, trail, lambda s, t, up, p: fin_color(s, t, up, p, rays=7.0, phase=side, tip0=0.45, tip_mix=0.7), ns=22, nt=10, thick_fn=lambda s, t: (0.16 * ((1 - s) ** 0.8) + 0.03) * ((1 - t) ** 1.4) + 0.012)
        root = Vector((-2.8, side * 5.5, -6.05))
        return mb.to_object('KunPelvic' + tag, 'KunFin', pivot=root, recalc=True)

    pelvic_r = build_pelvic(1, 'R')
    pelvic_l = build_pelvic(-1, 'L')

    # ── 尾巴：尾柄 + 两片分叉尾鳍 + 拖在身后的几缕凤尾羽带 ─────────────────────────
    tail_mb = MB()
    tail_joint = Vector((-16.2, 0.0, -3.85))
    tprof = [
        (-15.6, 2.0, -3.02, -4.6),
        (-16.5, 1.5, -3.26, -4.38),
        (-17.4, 1.16, -3.45, -4.22),
        (-18.2, 0.88, -3.58, -4.1),
        (-19.0, 0.62, -3.7, -3.98),
    ]
    trings = []
    tseg = 20
    txs = []
    for i in range(len(tprof) - 1):
        x0, h0, t0, b0 = tprof[i]
        x1, h1, t1, b1 = tprof[i + 1]
        for j in range(3):
            u = j / 3
            txs.append((x0 + (x1 - x0) * u, h0 + (h1 - h0) * u, t0 + (t1 - t0) * u, b0 + (b1 - b0) * u))
    txs.append(tprof[-1])
    tv, tf, tc = [], [], []
    for (x, hw, zt, zb) in txs:
        ring = []
        for p in super_ring(x, hw, zt, zb, tseg):
            ring.append(len(tv))
            tv.append(p)
            tc.append(kun_skin_color(p.x, p.y, p.z))
        trings.append(ring)
    for i in range(len(trings) - 1):
        A, B = trings[i], trings[i + 1]
        for k in range(tseg):
            tf.append((A[k], B[k], B[(k + 1) % tseg], A[(k + 1) % tseg]))
    cap_t = len(tv)
    tv.append(Vector((-19.16, 0.0, -3.84)))
    tc.append(ink_mid)
    A = trings[-1]
    for k in range(tseg):
        tf.append((cap_t, A[(k + 1) % tseg], A[k]))
    tail_mb.add(tv, tf, colors=tc)

    def tail_fns(side):
        def lead(s):
            x = -18.2 - 8.2 * s
            y = side * (0.3 + 7.0 * (s ** 0.92))
            z = -3.72 + 1.35 * (s ** 1.55) + 0.5 * math.sin(math.pi * s)
            return Vector((x, y, z))

        def trail(s):
            L = lead(s)
            chord = 5.8 * (1 - 0.78 * (s ** 1.15))
            if s > 0.22:
                chord *= 1 - 0.15 * (0.5 + 0.5 * math.cos((s - 0.22) * 5.6 * math.tau))
            return Vector((L.x - chord, L.y + side * 0.55 * s, L.z - chord * 0.16 - 0.15 * math.sin(math.pi * s)))

        return lead, trail

    for side in (1, -1):
        lead, trail = tail_fns(side)

        def tthick(s, t):
            return (0.3 * ((1 - s) ** 0.85) + 0.045) * ((1 - t) ** 1.5) + 0.014

        add_fin(tail_mb, lead, trail, lambda s, t, up, p, sd=side: fin_color(s, t, up, p, rays=8.0, phase=sd * 0.4, tip0=0.45, tip_mix=0.85), ns=34, nt=20, thick_fn=tthick, camber_fn=lambda s, t: 0.25 * (1 - s) * math.sin(math.pi * t))
    # 尾柄上的小背鳍
    def taildorsal_lead(s):
        return Vector((-17.6 - 2.6 * s, 0.0, -3.62 + 0.2 * s + 1.5 * (s ** 1.15) + 0.2 * math.sin(math.pi * s)))

    def taildorsal_trail(s):
        L = taildorsal_lead(s)
        cw = 1.05 * ((1 - s) ** 1.05) + 0.06
        return Vector((L.x - cw * 0.9, 0.0, L.z - cw * 0.25))

    add_fin(tail_mb, taildorsal_lead, taildorsal_trail, lambda s, t, up, p: feather_color(s, t, up, p, tip_mix=0.8, shaft_mix=0.3), ns=18, nt=8, normal_fn=lambda s, t: Vector((0, 1, 0)), thick_fn=lambda s, t: (0.09 * ((1 - s) ** 0.7) + 0.028) * ((1 - t) ** 0.8) + 0.016, close_root=False)
    # 凤尾羽带：三对细长的飘带从尾柄后方拖出去，带一点波浪起伏
    for side in (1, -1):
        for k in range(3):
            root = Vector((-18.3, side * (0.6 + 0.55 * k), -3.72 - 0.06 * k))
            direction = Vector((-1.0, side * (0.075 + 0.085 * k), -0.03 - 0.025 * k))
            length = 12.4 - 1.6 * k
            width = 2.75 - 0.36 * k

            def plume_curve(u, side=side, k=k):
                return Vector((-0.45 * u * u, side * (0.95 * math.sin(math.pi * u * 0.8) + (0.32 + 0.22 * k) * u), 1.35 * math.sin(math.pi * u * 1.1) * 0.9 + (0.5 - 0.2 * k) * u - 0.9 * u * u))

            add_feather(tail_mb, root, direction, length, width, Vector((0, 0.15 * side, 0.99)), lambda s, t, up, p, k=k, side=side: feather_color(s, t, up, p, tip_mix=1.0, shaft_mix=0.42, phase=k * 1.7 + side), curve=plume_curve, ns=26, nt=8, thick_scale=0.8)
    tail_obj = tail_mb.to_object('KunTail', 'KunFin', pivot=tail_joint, recalc=True)
    # 尾鳍与羽带上的星光
    tg = MB()
    tpts, tsizes = [], []
    for side in (1, -1):
        lead, trail = tail_fns(side)
        for i in range(7):
            s = 0.2 + 0.72 * (i / 6)
            C = lead(s).lerp(trail(s), 0.1) + Vector((0, 0, 0.12))
            tpts.append(C)
            tsizes.append(0.09 + 0.06 * ((i * 0.41) % 1))
        for k in range(3):
            root = Vector((-18.3, side * (0.6 + 0.55 * k), -3.72 - 0.06 * k))
            direction = Vector((-1.0, side * (0.075 + 0.085 * k), -0.03 - 0.025 * k)).normalized()
            length = 12.4 - 1.6 * k
            for u in (0.35, 0.62, 0.86):
                p = root + direction * (length * u) + Vector((-0.45 * u * u, side * (0.95 * math.sin(math.pi * u * 0.8) + (0.32 + 0.22 * k) * u), 1.35 * math.sin(math.pi * u * 1.1) * 0.9 + (0.5 - 0.2 * k) * u - 0.9 * u * u))
                tpts.append(p + Vector((0, 0, 0.14)))
                tsizes.append(0.09 + 0.05 * ((u + k * 0.3) % 1))
    glow_spots(tg, tpts, tsizes, [srgb('#d6fbff'), srgb('#c4fff2'), srgb('#ffe7b0')])
    tail_glow_obj = tg.to_object('KunTailGlow', 'KunGlow', pivot=tail_joint)

    # ── 背帆（小岛后面的一排羽状长帆）─────────────────────────────────────────────
    sail_mb = MB()
    sail_root = Vector((-8.0, 0.0, -1.42))
    sail_blades = [(-7.9, 1.7), (-8.7, 2.4), (-9.55, 3.1), (-10.4, 3.4), (-11.25, 3.0), (-12.1, 2.4), (-12.9, 1.8)]
    for bi, (bx, bh) in enumerate(sail_blades):
        topx = kun_top_at(bx, 0.0)

        def sail_curve(u, bi=bi):
            return Vector((-1.5 * u * u, 0.0, 0.22 * math.sin(math.pi * u)))

        add_feather(sail_mb, Vector((bx, 0.0, topx - 0.16)), Vector((-0.42 - 0.03 * bi, 0.0, 1.0)), bh, 1.2 - 0.04 * abs(bi - 3), Vector((0, 1, 0)), lambda s, t, up, p, bi=bi: feather_color(s, t, up, p, tip_mix=0.5, shaft_mix=0.3, phase=bi * 1.3), curve=sail_curve, ns=22, nt=8, thick_scale=0.9)
    sail_obj = sail_mb.to_object('KunSail', 'KunFin', pivot=sail_root, recalc=True)

    # ── 头冠：龙角 + 颊后的鬃鳍 + 脖子上一排羽鬃 ──────────────────────────────────
    crest_mb = MB()
    crest_root = Vector((11.5, 0.0, -1.3))

    def spline_points(ctrl, samples):
        pts = []
        n = len(ctrl)
        for i in range(samples):
            u = i / (samples - 1) * (n - 1)
            k = min(n - 2, int(u))
            t = u - k
            p0 = ctrl[max(0, k - 1)]
            p1 = ctrl[k]
            p2 = ctrl[k + 1]
            p3 = ctrl[min(n - 1, k + 2)]

            def cr(a, b, c, d):
                return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)

            pts.append(Vector((cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1]), cr(p0[2], p1[2], p2[2], p3[2]))))
        return pts

    # 龙角：一对向后上方分叉的鹿角形长角，根部墨色、往上变成古铜骨色
    for side in (1, -1):
        antler_ctrl = [
            (14.6, 1.92, kun_top_at(14.6, 1.92) - 0.18),
            (14.42, 2.17, -0.45), (13.68, 2.63, 0.48), (12.45, 3.19, 1.27),
            (10.7, 3.83, 2.0), (8.62, 4.08, 2.38),
        ]
        pts = spline_points([(px, side * py, pz) for (px, py, pz) in antler_ctrl], 20)
        radii = [0.3 * (1 - 0.8 * ((k / 19) ** 1.05)) + 0.04 for k in range(20)]
        av, af = tube_mesh(pts, radii, sides=8)
        acols = []
        for p in av:
            u = clamp((14.6 - p.x) / 6.0)
            col = mix(srgb('#2c2b31'), srgb('#a38b5e'), smoothstep(0.05, 0.6, u))
            col = mix(col, srgb('#e2d3a4'), smoothstep(0.62, 1.0, u) * 0.85)
            acols.append(tuple(c * (0.92 + 0.16 * fbm(p.x * 1.8, p.y * 1.8, p.z * 1.8)) for c in col))
        crest_mb.add(av, af, colors=acols)
        # 两根小分叉
        for tine_ctrl in [
            [(13.45, 2.73, 0.60), (13.46, 3.21, 1.22), (13.14, 3.63, 1.8), (12.44, 3.9, 2.28)],
            [(11.56, 3.54, 1.66), (11.28, 4.03, 2.17), (10.72, 4.44, 2.63), (10.05, 4.58, 3.0)],
        ]:
            pts2 = spline_points([(px, side * py, pz) for (px, py, pz) in tine_ctrl], 12)
            radii2 = [0.17 * (1 - 0.82 * (k / 11)) + 0.025 for k in range(12)]
            t2v, t2f = tube_mesh(pts2, radii2, sides=7)
            t2cols = []
            for p in t2v:
                u = clamp((p.z + 0.5) / 2.4)
                col = mix(srgb('#8d7850'), srgb('#e2d3a4'), smoothstep(0.3, 1.0, u) * 0.85)
                t2cols.append(tuple(c * (0.92 + 0.16 * fbm(p.x * 1.8, p.y * 1.8, p.z * 1.8)) for c in col))
            crest_mb.add(t2v, t2f, colors=t2cols)

    # 颊后的鬃鳍：每侧三片后掠的羽片，像龙鬃/鹏羽
    for side in (1, -1):
        for k, (rx, ry, rz, dx, dy, dz, ln, wd) in enumerate([
            (13.2, 5.0, -3.05, -0.86, 0.42, 0.28, 4.2, 1.0),
            (12.4, 5.4, -3.6, -0.9, 0.5, 0.04, 4.8, 1.15),
            (11.5, 5.7, -4.15, -0.92, 0.48, -0.16, 4.4, 1.05),
        ]):
            def cheek_curve(u, k=k, side=side):
                return Vector((-0.35 * u * u, side * (0.5 * math.sin(math.pi * u) + 0.2 * u), 0.5 * math.sin(math.pi * u) * (0.5 - k * 0.2)))
            add_feather(crest_mb, Vector((rx, side * ry, rz)), Vector((dx, side * dy, dz)), ln, wd, Vector((0, 0.2 * side, 0.98)), lambda s, t, up, p, k=k, side=side: feather_color(s, t, up, p, tip_mix=0.62, shaft_mix=0.3, phase=k * 0.8 + side), curve=cheek_curve, ns=16, nt=7, thick_scale=0.85)

    # 脖子上一排后掠的羽鬃
    neck_mane = [(12.2, 1.05, 0.72), (11.25, 1.4, 0.8), (10.3, 1.68, 0.85), (9.35, 1.82, 0.85), (8.4, 1.72, 0.78), (7.55, 1.45, 0.68)]
    for bi, (bx, bh, wd) in enumerate(neck_mane):
        topx = kun_top_at(bx, 0.0)

        def mane_curve(u, bi=bi):
            return Vector((-0.85 * u * u, 0.0, 0.16 * math.sin(math.pi * u)))

        add_feather(crest_mb, Vector((bx, 0.0, topx - 0.14)), Vector((-0.45 - 0.03 * bi, 0.0, 1.0)), bh, wd, Vector((0, 1, 0)), lambda s, t, up, p, bi=bi: feather_color(s, t, up, p, tip_mix=0.6, shaft_mix=0.32, phase=bi * 0.7), curve=mane_curve, ns=16, nt=7, thick_scale=0.85)
    crest_obj = crest_mb.to_object('KunCrest', 'KunFin', pivot=crest_root, recalc=True)

    # ── 长须：从身体内起笔，沿两条不同的弧向后散开 ─────────────────────────────
    whisk_mb = MB()
    whisk_root = Vector((13.6, 0.0, -4.4))
    whisk_color_a, whisk_color_b = srgb('#1b3a55'), srgb('#75b5ac')
    long_ctrl = [
        (15.32, kun_surface_y(15.32, -4.35) - 0.53, -4.35),
        (14.32, 5.85, -4.05), (12.65, 7.35, -3.65), (10.1, 8.6, -3.68),
        (7.28, 9.4, -4.15), (4.4, 9.65, -4.64), (1.62, 9.72, -4.67), (-0.68, 9.47, -4.21),
    ]
    short_ctrl = [
        (16.14, kun_surface_y(16.14, -4.99) - 0.42, -4.99),
        (15.08, 4.78, -5.42), (13.17, 6.38, -6.12), (10.75, 7.6, -6.48),
        (8.45, 8.25, -6.68), (6.15, 8.4, -6.43),
    ]
    for side in (1, -1):
        for ctrl, thick0, samples in ((long_ctrl, 0.29, 36), (short_ctrl, 0.21, 24)):
            cc = [(px, side * py, pz) for (px, py, pz) in ctrl]
            pts = spline_points(cc, samples)
            radii = [0.015 + thick0 * (1 - k / (samples - 1)) ** 1.12 for k in range(samples)]
            wv, wf = tube_mesh(pts, radii, sides=8)
            cols = []
            for p in wv:
                u = clamp((cc[0][0] - p.x) / (cc[0][0] - cc[-1][0]))
                c = mix(whisk_color_a, whisk_color_b, smoothstep(0.32, 1.0, u))
                cols.append(tuple(channel * (0.92 + 0.16 * fbm(p.x * 1.4, p.y * 1.4, p.z * 1.4)) for channel in c))
            whisk_mb.add(wv, wf, colors=cols)
    whisk_obj = whisk_mb.to_object('KunWhiskers', 'KunFin', pivot=whisk_root, recalc=True)

    # ── 背上的「泰山」：岛底宽岩面往外收薄，贴着背脊潜入鱼身 ───────────────────
    rock_mb = MB()
    na, nt = 144, 23
    sverts, scols, sfaces = [], [], []
    for i in range(na):
        a = (i / na) * math.tau
        r_in = saddle_inner(a)
        r_out = saddle_R(a) + 0.28 * math.cos(5 * a + 0.6)
        # 层理在不同方位错开，不形成一条等宽的镶边。
        taper_start = 0.70 + 0.040 * math.sin(4 * a + 0.7) + 0.021 * math.sin(7 * a)
        for j in range(nt + 1):
            t = j / nt
            r = r_in + (r_out - r_in) * (t ** 0.92)
            r += 0.55 * smoothstep(0.62, 1.0, t)
            x, y = saddle_xy(a, r)
            base = kun_top_at(x, y)
            lift = 1.22 * ((1 - t) ** 1.65) + 0.1
            lift += 0.55 * (fbm(x * 0.85 + 4.0, y * 0.85, 3.0 + t * 1.5) - 0.5) * math.sin(math.pi * min(1.0, t * 1.15 + 0.12))
            lift += 0.14 * math.sin(a * 11 + fbm(x * 0.5, y * 0.5, 2.0) * 5.0) * math.sin(math.pi * t * 0.9)
            z = base + lift
            strata = rock_bedding(x, y, z)
            ledge = smoothstep(0.32, 0.61, strata) - 0.5
            z += 0.27 * ledge * math.sin(math.pi * t)
            # 末端顺着背面下沉，不再另接一圈竖裙。沉入量覆盖身体呼吸及网格插值。
            taper = smoothstep(taper_start, 1.0, t) ** 1.4
            z += (base - 0.30 - z) * taper
            # 底色跟随相邻体表；石的纹理在接触线之前就开始退去。
            stone_cover = smoothstep(-0.055, 0.15, z - base)
            stone_cover = 1 - (1 - stone_cover) * smoothstep(0.52, 0.76, t)
            col = mix(rock_b, rock_a, smoothstep(0.18, 0.71, strata) * 0.72)
            col = mix(col, rock_c, smoothstep(0.47, 0.87, t) * 0.8)
            col = mix(kun_skin_color(x, y, base), col, stone_cover)
            # 池底上方留出游鱼的空间，压低的岩甲在池岸外并回背脊。
            pond_clearance = 1 - smoothstep(1.12, 1.43, pond_distance(x, y))
            if pond_clearance > 0:
                z -= max(0, z - terrain_height(x, y) + 0.12) * pond_clearance
            sverts.append(Vector((x, y, z)))
            scols.append(col)
    for i in range(na):
        A = i * (nt + 1)
        B = ((i + 1) % na) * (nt + 1)
        for j in range(nt):
            sfaces.append((A + j, B + j, B + j + 1, A + j + 1))
    rock_mb.add(sverts, sfaces, colors=scols)

    def collar_lift(rr, a):
        t_ = clamp((rr - saddle_inner(a)) / max(0.01, saddle_R(a) - saddle_inner(a)))
        return (1.22 * ((1 - t_) ** 1.65) + 0.1) if t_ < 1 else 0.12

    # 嶙峋岩峰：从岩甲外缘立起来的一圈山石（背若泰山）——往上收尖、带棱与层理的岩柱
    def add_rock_spire(mb, x, y, base, height, radius, seed, lean):
        levels, segs = 7, 12
        verts, cols, faces = [], [], []
        rings = []
        slope = Vector((lean[0], lean[1])).normalized()
        ridge = Vector((-slope.y, slope.x))
        root_color = mix(kun_skin_color(x, y, kun_top_at(x, y)), rock_c, 0.48)
        for li in range(levels):
            t = li / levels
            rr = radius * ((1 - t) ** 0.7)
            ring = []
            for k in range(segs):
                a = (k / segs) * math.tau
                jag = 1 + 0.42 * (fbm(math.cos(a) * 2.1 + seed, math.sin(a) * 2.1, t * 3.2 + seed) - 0.5) + 0.16 * math.sin(a * 5 + seed * 1.7)
                offset = (slope * (0.78 * math.cos(a)) + ridge * (1.28 * math.sin(a))) * rr * jag
                px = x + offset.x + lean[0] * t
                py = y + offset.y + lean[1] * t
                pz = base + height * t + 0.14 * (fbm(math.cos(a) * 1.7 + seed, math.sin(a) * 1.7, seed) - 0.5) * (1 - t)
                ring.append(len(verts))
                verts.append(Vector((px, py, pz)))
                strata = rock_bedding(px, py, pz)
                col = mix(rock_b, rock_a, strata)
                col = mix(col, rock_c, smoothstep(0.35, 0.8, fbm(px * 1.1 + seed, py * 1.1, 2.0)) * 0.55)
                warm = smoothstep(0.55, 0.8, fbm(px * 0.8, py * 0.8 + seed, 4.0))
                col = mix(col, rock_warm, warm * 0.5)
                col = tuple(c * (0.86 + 0.26 * _hash3(math.floor(px * 8), math.floor(py * 8), math.floor(pz * 8))) for c in col)
                # 岩峰脚与薄岩甲共用蓝灰过渡，保留断面上的亮色层理。
                cols.append(mix(root_color, col, smoothstep(0.07, 0.66, t)))
            rings.append(ring)
        for li in range(levels - 1):
            A, B = rings[li], rings[li + 1]
            for k in range(segs):
                faces.append((A[k], A[(k + 1) % segs], B[(k + 1) % segs], B[k]))
        tip_i = len(verts)
        verts.append(Vector((x + lean[0], y + lean[1], base + height * 1.05)))
        cols.append(mix(rock_a, rock_warm, 0.35))
        A = rings[-1]
        for k in range(segs):
            faces.append((A[k], A[(k + 1) % segs], tip_i))
        bot_i = len(verts)
        verts.append(Vector((x, y, base - 0.05)))
        cols.append(rock_c)
        A = rings[0]
        for k in range(segs):
            faces.append((A[(k + 1) % segs], A[k], bot_i))
        mb.add(verts, faces, colors=cols)

    # 岩峰让出庭院前沿，集中在远侧和两肩。
    peak_specs = [
        (0.55, 0.98, 1.22, 1.02),
        (1.40, 0.95, 1.82, 1.24), (1.65, 0.95, 1.16, 0.91),
        (2.55, 0.96, 1.65, 1.10), (2.77, 0.98, 0.96, 0.90),
        (3.32, 0.92, 0.87, 0.85), (5.76, 0.89, 0.83, 1.0),
    ]
    for i, (pa, prf, ph, pw) in enumerate(peak_specs):
        rr = saddle_R(pa) * prf
        x, y = saddle_xy(pa, rr)
        base = kun_top_at(x, y) + collar_lift(rr, pa) * 0.66 - 0.4
        add_rock_spire(rock_mb, x, y, base, ph, pw, i + 40.0, lean=(math.cos(pa) * ph * 0.22, math.sin(pa) * ph * 0.22))
    rock_obj = rock_mb.to_object('KunRock', 'KunRock', recalc=True, uv_scale=0.3)

    # ── 青苔与草芽：挤在岩峰和岩甲缝里的小苔垫，像真的苔藓 ──────────────────────────
    moss_mb = MB()
    mrnd = random.Random(2026)
    cushion_tops = []

    def add_moss_cushion(x, y, surf_z, r, tall=0.55):
        cushion_tops.append((x, y, surf_z + r * tall * 0.62, r))
        gv, gf = ico_mesh(1)
        col = mix(moss_dark, moss_mid, 0.15 + 0.45 * mrnd.random())
        if mrnd.random() < 0.22:
            col = mix(col, moss_light, 0.24)
        col = mix(col, soil, 0.14 * mrnd.random())
        cols_g = [tuple(c * (0.8 + 0.32 * fbm(v.x * 2.1 + x, v.y * 2.1 + y, v.z * 2.1 + surf_z)) for c in col) for v in gv]
        moss_mb.add(gv, gf, colors=cols_g, matrix=M((x, y, surf_z + r * tall * 0.32), rot=(0.1 * math.sin(x * 3), 0.1 * math.cos(y * 3), mrnd.random() * 3), scale=(r * 1.3, r * 1.12, r * tall)))

    for a in (0.6, 1.5, 2.5, 3.25, 5.8):
        for d, depth, size in [(-0.08, 0.83, 0.42), (0.06, 0.88, 0.31), (0.14, 0.92, 0.2)]:
            angle = a + d
            rho = saddle_R(angle) * depth
            x, y = saddle_xy(angle, rho)
            z = kun_top_at(x, y) + collar_lift(rho, angle) * 0.72 - 0.08
            add_moss_cushion(x, y, z, size)
    moss_obj = moss_mb.to_object('KunMoss', 'KunMoss', recalc=True, uv_scale=0.55)

    grass_mb = MB()
    grnd = random.Random(99)
    blade_cols = [srgb('#7fae4f'), srgb('#96c25c'), srgb('#6a9a44'), srgb('#a8cd6a')]
    for (gx, gy, gz, gr) in cushion_tops:
        if gr < 0.24:
            continue
        count = 3 + int(grnd.random() * 4)
        for k in range(count):
            a = grnd.random() * math.tau
            bx = gx + (grnd.random() - 0.5) * gr * 1.4
            by = gy + (grnd.random() - 0.5) * gr * 1.2
            bz = gz + 0.01
            h = 0.22 + 0.26 * grnd.random()
            lean = 0.12 + 0.16 * grnd.random()
            w = 0.036 + 0.03 * grnd.random()
            dx, dy = math.cos(a), math.sin(a)
            px, py = -dy, dx
            col = blade_cols[int(grnd.random() * len(blade_cols))]
            v0 = Vector((bx - px * w, by - py * w, bz))
            v1 = Vector((bx + px * w, by + py * w, bz))
            mx = bx + dx * lean * h * 0.35
            my = by + dy * lean * h * 0.35
            v2 = Vector((mx + px * w * 0.62, my + py * w * 0.62, bz + h * 0.55))
            v3 = Vector((mx - px * w * 0.62, my - py * w * 0.62, bz + h * 0.55))
            tip = Vector((bx + dx * lean * h, by + dy * lean * h, bz + h))
            cols = [tuple(c * 0.82 for c in col), tuple(c * 0.82 for c in col), col, col, tuple(min(1.0, c * 1.18) for c in col)]
            grass_mb.add([v0, v1, v2, v3, tip], [(0, 1, 3, 2), (2, 3, 4)], colors=cols)
    grass_obj = grass_mb.to_object('KunGrass', 'KunGrass')

    # ── 根须：从岛沿垂下来、爬过岩甲钻进背里的老树根 ───────────────────────────────
    root_mb = MB()
    root_angles = [0.56, 1.83, 2.64, 3.04]
    for i, a in enumerate(root_angles):
        ca, sa = math.cos(a), math.sin(a)
        # 根须属于缩放后的鲲鹏；把岛沿锚点逆变换进鲲鹏局部空间，
        # 让根头藏进岛壁，不会随鲲鹏放大后冒出草皮或悬在岛外。
        world_r = boundary_radius(a) - 0.34
        rr = world_r / KUN_SCALE
        x0, y0 = rr * ca, rr * sa
        z0 = (terrain_height(world_r * ca, world_r * sa) - 0.31) / KUN_SCALE
        r_t = min(saddle_R(a) * 0.96, rr + 0.85)
        x3, y3 = saddle_xy(a, r_t)
        z3 = kun_top_at(x3, y3) + collar_lift(r_t, a) * 0.42
        x1, y1, z1 = x0 + ca * 0.22, y0 + sa * 0.22, z0 - 0.48
        r_mid = (rr + r_t) * 0.5 * 1.04
        x2, y2 = saddle_xy(a, r_mid)
        z2 = z0 * 0.34 + z3 * 0.66 + 0.045 * math.sin(i * 2.1)
        tip_dx, tip_dy = ca * 0.28, sa * 0.28
        ctrl = [
            (x0, y0, z0),
            (x1, y1, z1),
            (x2 + 0.16 * math.sin(i * 1.3), y2 + 0.16 * math.cos(i * 1.7), z2),
            (x2 + (x3 - x2) * 0.62, y2 + (y3 - y2) * 0.62, z2 + (z3 - z2) * 0.5 + 0.08),
            (x3, y3, z3),
            (x3 + tip_dx, y3 + tip_dy, kun_top_at(x3 + tip_dx, y3 + tip_dy) - 0.13),
        ]
        pts = spline_points(ctrl, 14)
        radii = [0.078 * (1 - 0.76 * ((k / 13) ** 1.1)) + 0.016 for k in range(14)]
        rv, rf = tube_mesh(pts, radii, sides=7)
        cols = [mix(bark_dark, bark_light, 0.22 + 0.55 * fbm(p.x * 2.2, p.y * 2.2, p.z * 2.2)) for p in rv]
        root_mb.add(rv, rf, colors=cols)
    root_obj = root_mb.to_object('KunRoots', 'KunRoots', recalc=True)

    # ── 夜里的星光：身侧星宿、额头云纹、龙角尖与龙须梢的亮点 ─────────────────────────
    glow_mb = MB()
    glow_cols = [srgb('#d9fbf4'), srgb('#bfefff'), srgb('#f4fbff'), srgb('#a8f0e2'), srgb('#ffe3a3')]
    grnd = random.Random(77)
    for k in range(64):
        x = 17.4 - k * 0.52 + (grnd.random() - 0.5) * 0.24
        ang = ((-1) ** k) * (0.3 + 0.82 * ((k * 0.37) % 1))
        p = ring_point(x, ang)
        if p.z < -4.4:
            continue
        rho, ang2 = rock_radial(p.x, p.y)
        if p.z > -2.8 and rho < saddle_R(ang2) + 0.6:
            continue
        p = p * 1.004
        r = 0.055 + 0.07 * grnd.random()
        gv, gf = ico_mesh(1)
        col = glow_cols[k % len(glow_cols)]
        glow_mb.add(gv, gf, colors=[tuple(c * (0.85 + 0.25 * grnd.random()) for c in col) for _ in gv], matrix=M(p, scale=(r, r, r)))
    # 额头的云纹（一条卷曲的云头 + 几点星）
    for (fx, fy, fr) in [(17.5, 0.0, 0.07), (17.15, 0.26, 0.055), (17.15, -0.26, 0.055), (16.8, 0.0, 0.06), (16.45, 0.42, 0.05), (16.45, -0.42, 0.05), (16.1, 0.16, 0.045), (16.1, -0.16, 0.045), (15.75, 0.0, 0.05)]:
        p = Vector((fx, fy, kun_top_at(fx, fy) + 0.03))
        gv, gf = ico_mesh(1)
        glow_mb.add(gv, gf, colors=[srgb('#e9fbff')] * len(gv), matrix=M(p, scale=(fr, fr, fr * 0.6)))
    glow_obj = glow_mb.to_object('KunGlow', 'KunGlow')

    # 所有部件挂到 Kun 空物体下
    root = bpy.data.objects.new('Kun', None)
    root.empty_display_size = 2.0
    bpy.context.scene.collection.objects.link(root)
    parts = [
        body_obj, eye_obj, glint_obj,
        wing_r, wing_l, wing_glow_r, wing_glow_l,
        pelvic_r, pelvic_l,
        tail_obj, tail_glow_obj,
        sail_obj, crest_obj, whisk_obj,
        rock_obj, moss_obj, grass_obj, root_obj, glow_obj,
    ]
    for part in parts:
        part.parent = root
    # 缩放整个生物与岩肩，保持翼、尾、星点的局部轴心不变。
    root.scale = (KUN_SCALE,) * 3
    objs.append(root)
    objs.extend(parts)
    return objs


def build_potting():
    """盆架板面在 Z=0；陶盆、叶簇、蜗牛都是交给场景放置的局部模板。"""
    objects = []

    def part(b, suffix, mat='PottingMatte'):
        obj = b.to_object('Potting' + suffix, mat, recalc=True)
        objects.append(obj)
        return obj

    def block(b, pos, size, col, radius=0.015, axis='x'):
        v, f = rounded_box_mesh(*size, radius=radius, segments=2)
        b.add(v, f, color=srgb(col), matrix=M(pos), uvs=grain_uvs(v, axis))

    def bowl(b, pos, profile, color, seg=38):
        v, f, c = lathe_mesh(profile, seg=seg, color_fn=color if callable(color) else lambda _: srgb(color))
        b.add(v, f, colors=c, matrix=M(pos))

    def ball(b, at, size, color, rot=(0, 0, 0), seg=14, rings=9):
        pet_ball(b, at, size, srgb(color), rot, seg, rings)

    def tube(b, pts, r, color, sides=8):
        v, f = tube_mesh(pts, r, sides)
        b.add(v, f, color=srgb(color))

    structure = MB()
    for i, col in enumerate(('#a87c53', '#b18a60', '#be9569', '#b28960', '#ad835b', '#b99063', '#b0855b')):
        block(structure, (0, (i-3)*0.278, -0.043), (2.46, 0.272, 0.086), col)
    for y in (-0.914, 0.914):
        block(structure, (0, y, -0.14), (2.35, 0.102, 0.13), '#876447')
    for x in (-1.05, 1.05):
        block(structure, (x, 0, -0.16), (0.105, 1.85, 0.14), '#997251', axis='y')
        for y in (-0.78, 0.78):
            block(structure, (x, y, -0.34), (0.137, 0.137, 0.66), '#906c51', axis='z')
    part(structure, 'Deck', 'Wood')
    trim = MB()
    for x in (-1.05, 1.05):
        for y in (-0.84, 0.84):
            ball(trim, (x, y, 0.001), (0.018, 0.018, 0.006), '#654d3f', seg=8, rings=5)
    # 小蜗牛的归处，也让空着的左侧有一个可识别的木托。
    bowl(trim, (-1.00, 0.03, 0), [(0, 0), (.122, 0), (.141, .023), (.155, .047), (.151, .065), (.139, .062), (.125, .032), (0, .026)], '#cea878')
    part(trim, 'Trim')
    # 扩盆只在右侧接一块窄木台，不平移或缩小原桌及四只盆。
    wing = MB()
    for i, col in enumerate(('#a87c53', '#b18a60', '#be9569', '#b28960', '#ad835b', '#b99063', '#b0855b')):
        block(wing, (1.678, (i-3)*0.278, -0.043), (.888, .272, .086), col)
    for y in (-.914, .914):
        block(wing, (1.648, y, -.14), (.95, .102, .13), '#876447')
    block(wing, (1.97, 0, -.16), (.105, 1.85, .14), '#997251', axis='y')
    for y in (-.78, .78):
        block(wing, (1.97, y, -.4), (.137, .137, .78), '#906c51', axis='z')
    for y in (-.84, .84):
        ball(wing, (1.97, y, .001), (.018, .018, .006), '#654d3f', seg=8, rings=5)
    part(wing, 'Extension', 'Wood')
    # 桌角小灯：只在三维近景沿用庭院灯光偏好，不开额外阴影。
    metal = MB()
    pos = (.98, .035, 0)
    bowl(metal, pos, [(0,0),(.133,0),(.143,.02),(.135,.044),(.084,.075),(.078,.104),(.107,.107),(.108,.134),(0,.152)], '#77614f', 28)
    bowl(metal, (pos[0],pos[1],.282), [(0,0),(.117,0),(.123,.021),(.10,.049),(.059,.082),(.028,.112),(0,.122)], '#876953', 28)
    for i in range(4):
        a = i*math.tau/4+.3
        x, y = pos[0]+.102*math.cos(a), pos[1]+.102*math.sin(a)
        tube(metal,[(x,y,.128),(x,y,.306)],.009,'#9e805d')
    part(metal,'Lamp')
    globe = MB()
    bowl(globe, pos, [(0,.124),(.081,.125),(.097,.164),(.101,.223),(.081,.291),(0,.296)], '#e9ba76', 28)
    part(globe,'LampGlass','PottingLampGlow')

    palette = [('#c48161', '#e1ad89', '#ad6c4f'), ('#d7ccb1', '#eee0c7', '#b9a88b'),
               ('#8fa89d', '#c4cdc0', '#718c81'), ('#ce9b6f', '#ecd0a8', '#b47e55'),
               ('#a39abc', '#ded2e4', '#827894'), ('#7e9dae', '#c9dbe0', '#5a7f8d')]
    for i, (body, lip, base) in enumerate(palette):
        ceramic = MB()
        bowl(ceramic, (0, 0, .003), [(0,0),(.24,0),(.29,.015),(.314,.04),(.307,.062),(.287,.066),(.254,.036),(0,.033)], base)
        def clay_tone(p):
            band = .067 < p.z < .081 or .290 < p.z < .326 or p.z > .342
            wear = 0.018 * math.sin(p.x * 216 + p.y * 96 + p.z * 225)
            return mix(srgb(lip if band else body), srgb(base), .19 + wear)
        bowl(ceramic, (0, 0, .033), [(0,0),(.196,.005),(.219,.025),(.225,.058),(.229,.078),
            (.239,.144),(.263,.274),(.289,.286),(.294,.302),(.291,.324),(.272,.342),
            (.25,.344),(.239,.334),(.238,.304),(.225,.271),(.193,.075),(0,.038)], clay_tone)
        part(ceramic, 'Vessel'+str(i), 'PottingGlaze')
    for kind, colors in [('Dry', ('#6d4c38', '#997356')), ('Wet', ('#453226', '#654b37'))]:
        soil = MB()
        bowl(soil, (0,0,0), [(0,.29),(.174,.296),(.228,.307),(.218,.316),(0,.314)],
             lambda p: mix(srgb(colors[0]), srgb(colors[1]), .18 + .21 * _hash3(p.x*37, p.y*39, p.z)))
        for i in range(28):
            r = .211 * math.sqrt((i+.5)/28)
            a = i * 2.3999632
            u = .009 + .011 * _hash3(i, 12, 6)
            ball(soil, (r*math.cos(a),r*math.sin(a), .314), (u,u*.72,u*.42), colors[i%2], seg=7, rings=4)
        part(soil, 'Soil'+kind)

    # 三种剪影：薄荷成簇、金盏花竖着开、迷迭香针叶向上拢。
    for species in ('mint', 'calendula', 'rosemary'):
        for stage in ('sprout', 'leaf', 'mature'):
            b = MB()
            mature = stage == 'mature'
            stem_color, leaves = {
                'mint': ('#668b45', ('#497845','#6e9b50','#8aaf62')),
                'calendula': ('#5c793b', ('#4f743d','#75994c','#94ac64')),
                'rosemary': ('#718359', ('#365849','#547768','#92ab83')),
            }[species]
            stems = (1 if stage == 'sprout' else 3 if stage == 'leaf' or species == 'calendula' else 5)
            for i in range(stems):
                a = i * 2.399963
                bx, by = math.cos(a), math.sin(a)
                h = .15 if stage == 'sprout' else (.36 if stage == 'leaf' else .56) * (1-.12*i)
                reach = .023 if stems == 1 else .065 + i*.017
                tube(b, [(0,0,-.018),(bx*reach*.37,by*reach*.37,h*.49),(bx*reach,by*reach,h)],
                     [.016,.012,.008], stem_color)
                pairs = 1 if stage == 'sprout' else (4 if species == 'rosemary' else 2)
                for j in range(pairs):
                    at = .19 + .64 * (j+1)/(pairs+1)
                    for hand in (-1,1):
                        angle = a+j*1.22 + hand*math.pi*.47
                        width = (.064 if stage == 'sprout' else .097) if species != 'rosemary' else .024
                        length = (.089 if stage == 'sprout' else .13) * (1 - j*.08)
                        loc = (bx*reach*at + math.cos(angle)*length*.63, by*reach*at + math.sin(angle)*length*.63, h*at+.036)
                        ball(b, loc, (length,width*.56,.017 if species != 'rosemary' else .011), leaves[(i+j+(hand>0))%3],
                             (0,-.34 if species != 'rosemary' else -.65,angle), seg=12, rings=6)
                if mature and species == 'calendula':
                    top = (bx*reach, by*reach, h)
                    for circle, (n, radius, tone) in enumerate([(13,.070,'#dc8b30'),(11,.046,'#f5b846')]):
                        for j in range(n):
                            t = j*math.tau/n + circle*.13
                            ball(b,(top[0]+math.cos(t)*radius,top[1]+math.sin(t)*radius,top[2]+circle*.017),
                                 (.075-circle*.020,.030,.016),tone,(0,-.14,t),seg=10,rings=6)
                    ball(b,(top[0],top[1],top[2]+.024),(.057,.057,.024),'#ad5d24')
                elif stage != 'sprout':
                    ball(b,(bx*reach,by*reach,h),(.035,.039,.065),leaves[1], (0,-.31,a),seg=12,rings=7)
            part(b, species.capitalize()+stage.capitalize())

    # 三种新植物从幼苗就分形：三色堇的心形叶、草莓的三出叶、薰衣草的细长叶。
    for species in ('Viola', 'Strawberry', 'Lavender'):
        for stage, size, stems in [('Sprout', .45, 1), ('Leaf', .76, 3), ('Mature', 1, 5)]:
            b = MB()
            for i in range(stems):
                a = i * 2.399963
                x, y = math.cos(a), math.sin(a)
                if species == 'Lavender':
                    h = (.48 - .042*i) * size
                    bx, by = .095*x*size, .095*y*size
                    tube(b, [(0,0,-.01),(bx*.5,by*.5,h*.48),(bx,by,h)], [.011,.008,.006], '#657752')
                    for j in range(4 if stems > 1 else 2):
                        z = .14 + .16*j
                        for sign in (-1,1):
                            d = a + sign*1.14
                            ball(b,(bx*z+.071*math.cos(d)*size,by*z+.071*math.sin(d)*size,h*z+.055*size),
                                 (.093*size,.016*size,.010),( '#748e79' if j%2 else '#8b9d80'),(0,-.73,d),seg=9,rings=5)
                    if stage == 'Mature':
                        for j in range(5):
                            for k in range(3):
                                d = a+j*.72+k*math.tau/3
                                r = .028-.0028*j
                                ball(b,(bx+r*math.cos(d),by+r*math.sin(d),h-.062+.036*j),
                                     (.028,.018,.030),('#8172ab','#a28dc2','#c2a9d0')[(k+j)%3],(0,-.35,d),seg=8,rings=5)
                else:
                    h = (.31 - .025*i) * size
                    r = (.14 + i*.013) * size
                    bx, by = x*r, y*r
                    tube(b, [(0,0,-.01),(bx*.44,by*.44,h*.41),(bx,by,h)], [.013,.009,.006], '#63824d')
                    for j in range(3 if species == 'Strawberry' else 2):
                        d = a + (j-1)*1.06 if species == 'Strawberry' else a + (j-.5)*1.45
                        length = (.088 if species == 'Strawberry' else .079)*size
                        ball(b,(bx+length*.62*math.cos(d),by+length*.62*math.sin(d),h),
                             (length,.051*size,.012),('#538350','#6c9855','#8ca962')[(i+j)%3],
                             (0,-.16,d),seg=12,rings=6)
                    if stage != 'Mature' or i > 2:
                        continue
                    h = (.47-.06*i) if species == 'Viola' else (.20+.02*i)
                    px, py = x*.094, y*.094
                    tube(b, [(0,0,-.01),(px*.5,py*.5,h*.56),(px,py,h)], [.010,.008,.006], '#709052')
                    if species == 'Viola':
                        for j in range(5):
                            d = a+j*math.tau/5
                            co, si = math.cos(d), math.sin(d)
                            ball(b,(px+co*.053,py+si*.052,h+co*.033),
                                 (.079,.051,.017),('#b197cd','#8967ad','#816aa9','#e2b95f','#dbac63')[j],
                                 (0,-.43,d),seg=12,rings=7)
                            ball(b,(px+co*.033,py+si*.030,h+.013+co*.029),(.027,.019,.009),'#58436e',(0,-.43,d),seg=9,rings=5)
                        ball(b,(px,py,h+.021),(.023,.023,.018),'#f5d980',seg=12,rings=6)
                    else:
                        top = (px,py,h)
                        bowl(b,top,[(0,-.101),(.024,-.089),(.049,-.059),(.062,-.026),(.055,.002),(.030,.014),(0,.016)],'#cb5459',22)
                        for j in range(15):
                            d = j*2.399963
                            z = -.078+.076*j/14
                            r = .026+.034*math.sin(math.pi*(j+1)/19)
                            ball(b,(px+r*math.cos(d),py+r*math.sin(d),h+z),(.004,.004,.007),'#edc282',seg=7,rings=4)
                        for j in range(5):
                            d = j*math.tau/5
                            ball(b,(px+.035*math.cos(d),py+.035*math.sin(d),h+.01),
                                 (.036,.015,.008),'#63864e',(0,-.17,d),seg=8,rings=5)
            part(b, species+stage)

    dew = MB()
    bowl(dew,(0,0,0),[(0,-.058),(.054,-.046),(.072,-.012),(.064,.024),(.041,.061),(.015,.100),(0,.129)],'#a3e1e9',22)
    ball(dew,(-.028,-.056,.004),(.016,.009,.032),'#effbfa',(0,-.23,0),seg=10,rings=6)
    part(dew, 'Dew', 'PottingGlaze')

    snail = MB()
    ball(snail,(.016,0,.047),(.249,.110,.050),'#b2bc84',seg=24,rings=12)
    ball(snail,(.126,0,.104),(.125,.084,.085),'#bbc693',(0,-.32,0))
    ball(snail,(.199,0,.152),(.078,.075,.077),'#c8ce98',seg=20,rings=12)
    for side in (-1,1):
        eye = (.244,side*.091,.295)
        tube(snail,[(.21,side*.037,.188),(.22,side*.064,.253),eye],[.016,.012,.010],'#b2bc84')
        ball(snail,eye,(.027,.026,.027),'#d1d5a5')
        ball(snail,(eye[0]+.017,eye[1],eye[2]+.002),(.013,.015,.015),'#3e3935')
    ball(snail,(-.075,0,.161),(.173,.108,.158),'#bd8052',seg=26,rings=14)
    for side in (-1,1):
        spiral=[]
        for j in range(48):
            t=j/47
            r=.008+.129*t
            angle=t*math.tau*1.53
            y=(max(0,1-(r/.166)**2)**.5*.106 + .004)*side
            spiral.append((-.075+math.cos(angle)*r,y,.161+math.sin(angle)*r))
        tube(snail,spiral,[.007+.004*j/47 for j in range(48)],'#eabc83',6)
    part(snail,'Snail','PottingGlaze')
    bed = MB()
    # 夜间两片软叶围住壳，不把满桌的木托换成另一个物件。
    ball(bed, (-1.04, .015, .042), (.213, .098, .027), '#789473', (0, -.13, .22))
    ball(bed, (-1.075, -.075, .021), (.15, .061, .022), '#a1a676', (0, .11, -.26))
    tube(bed, [(-1.21,.023,.053),(-1.06,.011,.064),(-.885,.003,.059)], .008, '#c3c293', 7)
    part(bed, 'SnailBed')

    # 壶口朝局部 +X，水壶展台与照料时的倾角共用一个壶身原点。
    cans = [
        ('CanPlastic', '#77ada1', '#c3dad0', .136, .204, 'PottingGlaze'),
        ('CanIron', '#64717a', '#a7acaa', .149, .218, 'PottingToolMetal'),
        ('CanSilver', '#b3cad7', '#e2e7dd', .126, .263, 'PottingToolMetal'),
        ('CanGold', '#bf9142', '#efd097', .163, .229, 'PottingToolMetal'),
    ]
    for i, (name, main, rim, r, h, material) in enumerate(cans):
        can = MB()
        if i == 0:
            block(can, (-.02,0,.101), (.27,.205,.194), main, .064)
        else:
            bowl(can, (-.022,0,0), [(0,.008),(r*.79,.008),(r*.91,.027),(r,.067),
                (r*.96,h*.57),(r*.74,h*.87),(r*.59,h),(r*.43,h),(r*.38,h-.022),(0,h-.023)], main, 32)
        bowl(can, (-.024,0,h-.006), [(0,0),(r*.44,0),(r*.50,.013),(r*.47,.023),(r*.35,.023),
            (r*.31,.009),(0,.004)], rim, 24)
        tube(can,[(-.115,0,.058),(-.217,0,.054),(-.26,0,.113),(-.236,0,.205),
                  (-.169,0,h+.04),(-.078,0,h-.008)], [.022,.022,.020,.020,.021,.021], rim, 10)
        spout = [(.056,0,.066),(.139,0,.097),(.213,0,.159 if i < 2 else .143),
                 (.299+.035*i,0,h+.005)]
        tube(can,spout,[.047,.036,.025,.022],main,14)
        x, _, z = spout[-1]
        ball(can,(x,0,z),(.034 if i < 2 else .044,.05,.033),rim,(0,-.28,0),seg=14,rings=8)
        for y in (-.024, 0, .024):
            ball(can,(x+.023,y,z+.005),(.008,.006,.006),'#514e49',seg=7,rings=5)
        if i == 1:
            for level in (.073,.114,.153):
                bowl(can,(-.022,0,level),[(r*.95,0),(r*.99,.003),(r*.96,.008)],rim,28)
        if i >= 2:
            ball(can,(-.018,-r*.92,h*.56),(.035,.012,.048),rim,(0,-.24,0),seg=12,rings=7)
        if i == 3:
            tube(can,[(.012,0,h+.004),(-.038,0,h+.078),(-.119,0,h+.073),(-.171,0,h+.018)],.014,rim,10)
        part(can,name,material)

    compost = MB()
    block(compost,(0,0,.113),(.229,.148,.213),'#ba8e65',.039)
    block(compost,(0,0,.219),(.206,.096,.041),'#dbc09a',.012)
    block(compost,(0,-.074,.121),(.132,.019,.111),'#ead7ad',.013)
    ball(compost,(-.009,-.084,.123),(.026,.015,.037),'#72916f',(0,.56,0),seg=10,rings=7)
    part(compost,'FeedBasic')

    pellets = MB()
    bowl(pellets,(0,0,0),[(0,0),(.105,0),(.113,.027),(.112,.148),(.093,.173),(.086,.209),(0,.209)],'#829c9b',28)
    bowl(pellets,(0,0,.198),[(0,0),(.101,0),(.102,.032),(.088,.043),(0,.043)],'#d1b791',28)
    block(pellets,(0,-.108,.102),(.116,.019,.075),'#e7d8b8',.014)
    for x,z in ((-.024,.107),(.027,.112),(.001,.080)):
        ball(pellets,(x,-.121,z),(.011,.009,.011),'#647e77',seg=8,rings=5)
    part(pellets,'FeedMineral','PottingGlaze')

    tonic = MB()
    bowl(tonic,(0,0,0),[(0,0),(.068,0),(.092,.033),(.098,.092),(.091,.158),(.063,.195),
        (.038,.216),(.035,.261),(0,.263)],'#a27ba7',28)
    bowl(tonic,(0,0,.237),[(0,0),(.043,0),(.048,.037),(.033,.059),(0,.067)],'#d0ad77',24)
    block(tonic,(0,-.094,.102),(.100,.017,.079),'#ede0c7',.015)
    ball(tonic,(0,-.107,.104),(.021,.007,.028),'#967097',(0,.26,0),seg=9,rings=6)
    part(tonic,'FeedTonic','PottingGlaze')
    return objects


# ── export & preview ─────────────────────────────────────────────────────────────


def reset_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat)
    _material_cache.clear()


def export_glb(name, objects, path):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    desired = dict(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_apply=name == 'island',
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_vertex_color='ACTIVE',
        export_all_vertex_colors=False,
        export_attributes=False,
        export_cameras=False,
        export_lights=False,
        export_extras=False,
        export_animations=False,
        export_skins=name != 'island',
        export_morph=name == 'naiwa',
        export_try_sparse_sk=True,
    )
    props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kwargs = {k: v for k, v in desired.items() if k in props}
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except Exception as exc:  # noqa
        print('[export] retry without vertex colour enum:', exc)
        kwargs.pop('export_vertex_color', None)
        kwargs['export_colors'] = True
        bpy.ops.export_scene.gltf(**kwargs)
    print(f'[export] {name}: {len(objects)} objects, {os.path.getsize(path) / 1024:.0f} KB')
    for obj in objects:
        obj.select_set(False)


def setup_preview_world():
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 900
    scene.render.resolution_y = 700
    scene.render.film_transparent = False
    world = bpy.data.worlds.new('PreviewWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.72, 0.8, 0.9, 1)
    bg.inputs[1].default_value = 0.9
    scene.world = world
    # brighten preview materials so vertex colours read clearly
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            bsdf.inputs['Roughness'].default_value = 0.85
    # key sun + fill
    light_data = bpy.data.lights.new('PreviewSun', 'SUN')
    light_data.energy = 3.2
    light_data.color = (1.0, 0.93, 0.82)
    light = bpy.data.objects.new('PreviewSun', light_data)
    light.rotation_euler = Euler((0.85, 0.15, 0.7), 'XYZ')
    scene.collection.objects.link(light)
    fill_data = bpy.data.lights.new('PreviewFill', 'AREA')
    fill_data.energy = 300
    fill_data.size = 8
    fill_data.color = (0.75, 0.85, 1.0)
    fill = bpy.data.objects.new('PreviewFill', fill_data)
    fill.location = (6, -8, 6)
    look_at(fill, (0, 0, 1))
    scene.collection.objects.link(fill)


def render_preview(path, cam_loc, target, lens=50, ortho=None):
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new('PreviewCam')
    cam_data.lens = lens
    if ortho:
        cam_data.type = 'ORTHO'
        cam_data.ortho_scale = ortho
    cam = bpy.data.objects.new('PreviewCam', cam_data)
    cam.location = Vector(cam_loc)
    look_at(cam, target)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)
    print('[preview]', path)


def main():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    out_dir = None
    preview_dir = None
    i = 0
    while i < len(args):
        if args[i] == '--out':
            out_dir = args[i + 1]
            i += 2
        elif args[i] == '--preview':
            preview_dir = args[i + 1]
            i += 2
        else:
            i += 1

    bpy.ops.wm.read_factory_settings(use_empty=True)
    if preview_dir:
        os.makedirs(preview_dir, exist_ok=True)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)

    if '--island-only' not in args:
        build_pet_exports(out_dir, preview_dir)
    if '--pets-only' not in args:
        build_island_exports(out_dir, preview_dir)


def build_pet_exports(out_dir, preview_dir):
    # character
    reset_scene()
    mossy = build_mossy()
    if preview_dir:
        setup_preview_world()
        bpy.context.scene.render.resolution_x = 800
        bpy.context.scene.render.resolution_y = 800
        render_preview(os.path.join(preview_dir, 'mossy.png'), (0.6, -4.4, 1.65), (0, 0, 1.1), lens=62)
    if out_dir:
        export_glb('mossy', mossy, os.path.join(out_dir, 'mossy.glb'))

    reset_scene()
    naiwa = build_naiwa()
    if preview_dir:
        setup_preview_world()
        render_preview(os.path.join(preview_dir, 'naiwa.png'), (0.55, -4.5, 1.65), (0, 0, 1.1), lens=62)
    if out_dir:
        export_glb('naiwa', naiwa, os.path.join(out_dir, 'naiwa.glb'))


def build_island_exports(out_dir, preview_dir):
    # island
    reset_scene()
    island, markers = build_island()
    kun = build_kunpeng()
    if preview_dir:
        setup_preview_world()
        render_preview(os.path.join(preview_dir, 'island.png'), (7.5, -15.5, 8.6), (0, 0, 0.8), lens=42)
        render_preview(os.path.join(preview_dir, 'island-front.png'), (0, -17, 4.2), (0, 0, 0.9), lens=42)
        render_preview(os.path.join(preview_dir, 'kun-home.png'), (0, -21.6, 6.1), (0, 0, -1.0), lens=42)
        render_preview(os.path.join(preview_dir, 'kun-panorama.png'), (40, -66, 20), (0, -1.0, -2.4), lens=34)
        render_preview(os.path.join(preview_dir, 'kun-side.png'), (1, -70, 4), (0, 0, -2.4), lens=40)
        render_preview(os.path.join(preview_dir, 'kun-head.png'), (30, -14, 2.5), (15, 0, -2.6), lens=48)
        render_preview(os.path.join(preview_dir, 'kun-wing.png'), (22, -34, 18), (0, -8, -1.0), lens=40)
    if out_dir:
        export_glb('island', island + kun + markers + build_potting(), os.path.join(out_dir, 'island.glb'))


if __name__ == '__main__':
    main()
