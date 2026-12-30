"""Build an optional editable Blender handoff from the derived GLB only.
Run with Blender --background --factory-startup --python-exit-code 1
--python scripts/qa/v064-ada/blender.py -- <derived asset directory>.
"""
import sys
import json
import hashlib
from pathlib import Path
import bpy
from mathutils import Vector

if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError('Use an empty background session. Never reset an open project.')
root = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
source = root / 'Ada-Face64.glb'
output = root / 'Ada-Face64.blend'
if output.exists():
    raise FileExistsError(output)
report = json.loads((root / 'rig.json').read_text())
assert hashlib.sha256(source.read_bytes()).hexdigest() == report['revision']
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24
scene.frame_start, scene.frame_end = 0, 191
bpy.ops.import_scene.gltf(filepath=str(source), bone_heuristic='BLENDER', merge_vertices=False)
rig, = [o for o in scene.objects if o.type == 'ARMATURE']
print('Objects', [(o.name, o.type) for o in scene.objects])
meshes = [o for o in scene.objects if o.type == 'MESH' and o.find_armature() == rig]
geometry = report.get('geometry')
mesh, = [o for o in meshes if not geometry or o.name == 'Ada']
assert len(rig.data.bones) == 69
if geometry:
    assert len(meshes) == 1 + len(geometry['parts'])
    for part in geometry['parts']:
        obj = bpy.data.objects[part['name']]
        assert obj in meshes and len(obj.data.polygons) == part['triangles']
        if part['roles']:
            assert list(obj.data.shape_keys.key_blocks.keys())[1:] == part['roles']
else:
    assert len(mesh.data.vertices) == 20616
assert mesh.find_armature() == rig
assert rig.animation_data and rig.animation_data.action
assert len(mesh.data.uv_layers) == 1 and len(mesh.data.polygons) == (geometry['bodyTriangles'] if geometry else 26000)
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
rig.show_in_front = True
rig.data.show_names = True
rig.data.display_type = 'OCTAHEDRAL'
face = rig.data.collections.new('Ada | Face 64')
body = rig.data.collections.new('Ada | Body')
names = [item['name'] for item in report['mapping']]
for b in rig.data.bones:
    for group in list(b.collections):
        group.unassign(b)
    if b.name in names:
        face.assign(b)
        assert b.parent.name == 'mixamorig:Head'
    else:
        body.assign(b)
body.is_visible = False
# Length changes only the drawn tip of these three unconnected leaves.
# Preserve the imported bind matrices, axes and animation.
bind = {name: rig.data.bones[name].matrix_local.copy() for name in names}
bpy.ops.object.mode_set(mode='EDIT')
for name in names:
    b = rig.data.edit_bones[name]
    assert not b.children and not b.use_connect
    b.length = .035 if name == names[0] else .021
bpy.ops.object.mode_set(mode='OBJECT')
for i, name in enumerate(names):
    bone = rig.data.bones[name]
    assert max(abs(a-b) for ra, rb in zip(bone.matrix_local, bind[name]) for a,b in zip(ra,rb)) < 1e-5
    bone.color.palette = ('THEME09', 'THEME04', 'THEME03')[i]
    count = sum(any(g.group == obj.vertex_groups[name].index and g.weight > 0 for g in v.groups)
                for obj in meshes if name in obj.vertex_groups for v in obj.data.vertices)
    # Blender strips orphan rows, including unused sphere poles. Compare
    # the actual retained count measured on the indexed glTF primitives.
    assert count == report['mapping'][i].get('indexedRows', report['mapping'][i]['weightedRows']), (name, count)
    print(name, 'weighted rows', count)
for image in bpy.data.images:
    if image.type == 'IMAGE' and image.has_data and not image.packed_file:
        image.pack()
scene.frame_set(18)
rig.data.pose_position = 'REST'
rig.data.bones.active = rig.data.bones[names[0]]
rig['source_sha256'] = report['sourceRevision']
rig['derived_sha256'] = report['revision']
for area in bpy.context.screen.areas:
    if area.type != 'VIEW_3D':
        continue
    space = area.spaces.active
    space.shading.type = 'SOLID'
    space.shading.light = 'FLAT'
    space.shading.color_type = 'TEXTURE'
    space.overlay.show_floor = False
    space.overlay.show_axis_x = False
    space.overlay.show_axis_y = False
    space.overlay.show_cursor = False
    view = space.region_3d
    view.view_perspective = 'ORTHO'
    view.view_location = Vector((0, 0, 1.015))
    view.view_rotation = Vector((0, 1, 0)).to_track_quat('-Z', 'Y')
    view.view_distance = .72
bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True)
bpy.ops.wm.open_mainfile(filepath=str(output), load_ui=False)
reopened, = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE']
assert all(reopened.data.bones.get(name) for name in names)
assert reopened.animation_data.action
if geometry:
    for part in geometry['parts']:
        if part['roles']:
            keys = bpy.data.objects[part['name']].data.shape_keys.key_blocks
            assert list(keys.keys())[1:] == part['roles']
assert any(i.packed_file and i.size[0] == 2048 for i in bpy.data.images)
print('Verified packed texture, three face joints and body action after reopen.')
