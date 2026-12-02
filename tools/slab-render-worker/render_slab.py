"""Cardbit slab turntable renderer.

Builds Cardbit's own graded-slab scene from code (no imported models), maps the slab's
front and back photos onto it, and renders a seamless looping turntable video plus a
poster still.

Run with Blender's Python (the `bpy` wheel or `blender -b -P render_slab.py -- ...`):

    python render_slab.py --front front.jpg --back back.jpg --out out_dir \
        [--size 1080] [--seconds 10] [--fps 30] [--samples 128] [--grader PSA|CGC|BGS|SGC|TAG] [--device auto|optix|cuda|cpu]

Outputs in out_dir: turntable.mp4 (H.264, loops seamlessly), poster.jpg (front view).
"""

import argparse
import math
import os
import sys

import bpy
import numpy as np

# ---- Cardbit look (near-black teal, Latch cyan, cobalt depth) -----------------------------
BG_DEEP = (0.004, 0.012, 0.014)  # near-black teal (linear)
CYAN = (0.05, 0.75, 0.95)  # Latch cyan (linear-ish)
COBALT = (0.05, 0.08, 0.85)  # #4057F5 in linear


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument("--front", required=True)
    p.add_argument("--back", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--size", type=int, default=1080)
    p.add_argument("--seconds", type=float, default=10.0)
    p.add_argument("--fps", type=int, default=30)
    p.add_argument("--samples", type=int, default=128)
    p.add_argument("--device", default="auto")
    p.add_argument("--grader", default="PSA", help="PSA, CGC, BGS, SGC, TAG or OTHER: picks the holder size")
    p.add_argument("--still-only", action="store_true", help="render poster only (for quick checks)")
    p.add_argument("--frames", type=str, default="", help="comma list of frame numbers to render as PNGs (debug)")
    return p.parse_args(argv)


# ---- image prep ------------------------------------------------------------------------------
def load_trimmed(path, name):
    """Load a photo and trim a flat background border (scans often have a white or grey margin)."""
    img = bpy.data.images.load(os.path.abspath(path))
    img.name = name
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, :, :3]
    corners = np.concatenate([px[:4, :4].reshape(-1, 3), px[:4, -4:].reshape(-1, 3), px[-4:, :4].reshape(-1, 3), px[-4:, -4:].reshape(-1, 3)])
    bg = np.median(corners, axis=0)
    diff = np.abs(px - bg).max(axis=2) > 0.06
    rows = np.where(diff.mean(axis=1) > 0.02)[0]
    cols = np.where(diff.mean(axis=0) > 0.02)[0]
    if len(rows) == 0 or len(cols) == 0:
        return img, (0.0, 0.0, 1.0, 1.0), w / h
    y0, y1, x0, x1 = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1
    # only trim if it removes a real margin, never into the slab
    if (y1 - y0) * (x1 - x0) < 0.97 * w * h:
        crop = (x0 / w, y0 / h, x1 / w, y1 / h)  # in image pixel space; Blender rows are bottom-up
        aspect = (x1 - x0) / (y1 - y0)
        return img, crop, aspect
    return img, (0.0, 0.0, 1.0, 1.0), w / h


# ---- scene helpers ---------------------------------------------------------------------------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree.nodes, m.node_tree.links


def principled(nodes):
    return nodes.get("Principled BSDF") or nodes.new("ShaderNodeBsdfPrincipled")


def photo_material(name, img, crop, flip_x):
    """Slab photo: mostly true-colour (emission) so the scan reads exactly, with a little diffuse
    so studio light still shapes it."""
    m, n, l = mat(name)
    out = n.get("Material Output")
    bsdf = principled(n)
    bsdf.inputs["Roughness"].default_value = 0.5
    bsdf.inputs["Specular IOR Level"].default_value = 0.2
    tex = n.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Cubic"
    tex.extension = "CLIP"
    uv = n.new("ShaderNodeTexCoord")
    mapping = n.new("ShaderNodeMapping")
    x0, y0, x1, y1 = crop
    # Blender images are bottom-up; crop given top-down
    sx, sy = (x1 - x0), (y1 - y0)
    if flip_x:
        mapping.inputs["Location"].default_value = (x1, 1 - y1, 0)
        mapping.inputs["Scale"].default_value = (-sx, sy, 1)
    else:
        mapping.inputs["Location"].default_value = (x0, 1 - y1, 0)
        mapping.inputs["Scale"].default_value = (sx, sy, 1)
    l.new(uv.outputs["UV"], mapping.inputs["Vector"])
    l.new(mapping.outputs["Vector"], tex.inputs["Vector"])
    dim = n.new("ShaderNodeMix"); dim.data_type = "RGBA"; dim.blend_type = "MULTIPLY"
    dim.inputs["Factor"].default_value = 1.0; dim.inputs["B"].default_value = (0.32, 0.32, 0.32, 1)
    l.new(tex.outputs["Color"], dim.inputs["A"])
    l.new(dim.outputs["Result"], bsdf.inputs["Base Color"])
    l.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.78
    l.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m


def acrylic_material():
    m, n, l = mat("Cardbit Acrylic")
    b = principled(n)
    b.inputs["Base Color"].default_value = (0.92, 0.97, 1.0, 1)
    # a touch of roughness: a perfect mirror turns the thin bevels into sparkling, flickering edges as the slab turns
    b.inputs["Roughness"].default_value = 0.06
    b.inputs["IOR"].default_value = 1.49
    b.inputs["Transmission Weight"].default_value = 1.0
    b.inputs["Coat Weight"].default_value = 0.25
    b.inputs["Coat Roughness"].default_value = 0.07
    return m


def edge_material():
    """Slab rim seen edge-on: thick frosted acrylic catching cyan rim light."""
    m, n, l = mat("Cardbit Slab Edge")
    b = principled(n)
    b.inputs["Base Color"].default_value = (0.35, 0.42, 0.46, 1)
    b.inputs["Roughness"].default_value = 0.2
    b.inputs["IOR"].default_value = 1.49
    b.inputs["Transmission Weight"].default_value = 0.85
    return m


def floor_material():
    """Dark glossy digital floor: reflective glass-black with a faint cyan grid that fades out."""
    m, n, l = mat("Cardbit Floor")
    out = n.get("Material Output")
    b = principled(n)
    b.inputs["Base Color"].default_value = (*BG_DEEP, 1)
    b.inputs["Roughness"].default_value = 0.22
    b.inputs["Specular IOR Level"].default_value = 0.35
    coord = n.new("ShaderNodeTexCoord")
    sep = n.new("ShaderNodeSeparateXYZ")
    l.new(coord.outputs["Object"], sep.inputs["Vector"])
    # grid lines: |frac(x/cell)-0.5| close to 0.5
    def grid_axis(sock):
        div = n.new("ShaderNodeMath"); div.operation = "DIVIDE"; div.inputs[1].default_value = 0.06
        l.new(sock, div.inputs[0])
        fr = n.new("ShaderNodeMath"); fr.operation = "FRACT"; l.new(div.outputs[0], fr.inputs[0])
        sub = n.new("ShaderNodeMath"); sub.operation = "SUBTRACT"; sub.inputs[1].default_value = 0.5; l.new(fr.outputs[0], sub.inputs[0])
        ab = n.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; l.new(sub.outputs[0], ab.inputs[0])
        st = n.new("ShaderNodeMath"); st.operation = "GREATER_THAN"; st.inputs[1].default_value = 0.485; l.new(ab.outputs[0], st.inputs[0])
        return st.outputs[0]
    gx, gy = grid_axis(sep.outputs["X"]), grid_axis(sep.outputs["Y"])
    gmax = n.new("ShaderNodeMath"); gmax.operation = "MAXIMUM"; l.new(gx, gmax.inputs[0]); l.new(gy, gmax.inputs[1])
    # radial fade + glow ring under the slab
    vlen = n.new("ShaderNodeVectorMath"); vlen.operation = "LENGTH"; l.new(coord.outputs["Object"], vlen.inputs[0])
    fade = n.new("ShaderNodeMapRange"); fade.inputs["From Min"].default_value = 0.08; fade.inputs["From Max"].default_value = 0.42
    fade.inputs["To Min"].default_value = 1.0; fade.inputs["To Max"].default_value = 0.0
    l.new(vlen.outputs["Value"], fade.inputs["Value"])
    gridv = n.new("ShaderNodeMath"); gridv.operation = "MULTIPLY"; l.new(gmax.outputs[0], gridv.inputs[0]); l.new(fade.outputs["Result"], gridv.inputs[1])
    # ring: 1 - smoothstep(|r - R|)
    ringd = n.new("ShaderNodeMath"); ringd.operation = "SUBTRACT"; ringd.inputs[1].default_value = 0.095; l.new(vlen.outputs["Value"], ringd.inputs[0])
    ringa = n.new("ShaderNodeMath"); ringa.operation = "ABSOLUTE"; l.new(ringd.outputs[0], ringa.inputs[0])
    ringm = n.new("ShaderNodeMapRange"); ringm.interpolation_type = "SMOOTHSTEP"
    ringm.inputs["From Min"].default_value = 0.0; ringm.inputs["From Max"].default_value = 0.004
    ringm.inputs["To Min"].default_value = 1.0; ringm.inputs["To Max"].default_value = 0.0
    l.new(ringa.outputs[0], ringm.inputs["Value"])
    halo = n.new("ShaderNodeMapRange"); halo.interpolation_type = "SMOOTHSTEP"
    halo.inputs["From Min"].default_value = 0.0; halo.inputs["From Max"].default_value = 0.2
    halo.inputs["To Min"].default_value = 0.06; halo.inputs["To Max"].default_value = 0.0
    l.new(vlen.outputs["Value"], halo.inputs["Value"])
    s1 = n.new("ShaderNodeMath"); s1.operation = "MULTIPLY"; s1.inputs[1].default_value = 0.025; l.new(gridv.outputs[0], s1.inputs[0])
    s2 = n.new("ShaderNodeMath"); s2.operation = "MULTIPLY"; s2.inputs[1].default_value = 0.0; l.new(ringm.outputs["Result"], s2.inputs[0])
    a1 = n.new("ShaderNodeMath"); a1.operation = "ADD"; l.new(s1.outputs[0], a1.inputs[0]); l.new(s2.outputs[0], a1.inputs[1])
    a2 = n.new("ShaderNodeMath"); a2.operation = "ADD"; l.new(a1.outputs[0], a2.inputs[0]); l.new(halo.outputs["Result"], a2.inputs[1])
    b.inputs["Emission Color"].default_value = (*CYAN, 1)
    l.new(a2.outputs[0], b.inputs["Emission Strength"])
    l.new(b.outputs["BSDF"], out.inputs["Surface"])
    return m


def backdrop_material():
    """Soft nebula wall far behind (out of focus): deep teal with cobalt and cyan clouds."""
    m, n, l = mat("Cardbit Nebula")
    out = n.get("Material Output")
    for nd in list(n):
        if nd.type == "BSDF_PRINCIPLED":
            n.remove(nd)
    em = n.new("ShaderNodeEmission")
    coord = n.new("ShaderNodeTexCoord")
    noise = n.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 1.6; noise.inputs["Detail"].default_value = 6; noise.inputs["Roughness"].default_value = 0.55
    l.new(coord.outputs["Object"], noise.inputs["Vector"])
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.35; ramp.color_ramp.elements[0].color = (*BG_DEEP, 1)
    e = ramp.color_ramp.elements.new(0.6); e.color = (COBALT[0] * 0.05, COBALT[1] * 0.05, COBALT[2] * 0.05, 1)
    ramp.color_ramp.elements[1].position = 0.8; ramp.color_ramp.elements[1].color = (CYAN[0] * 0.06, CYAN[1] * 0.06, CYAN[2] * 0.06, 1)
    l.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    l.new(ramp.outputs["Color"], em.inputs["Color"])
    em.inputs["Strength"].default_value = 1.0
    l.new(em.outputs["Emission"], out.inputs["Surface"])
    return m


def platform_materials():
    top, n, l = mat("Cardbit Platform Top")
    b = principled(n)
    b.inputs["Base Color"].default_value = (0.012, 0.03, 0.035, 1)
    b.inputs["Metallic"].default_value = 0.6
    b.inputs["Roughness"].default_value = 0.12
    # concentric engraved rings that glow faintly
    coord = n.new("ShaderNodeTexCoord")
    vlen = n.new("ShaderNodeVectorMath"); vlen.operation = "LENGTH"; l.new(coord.outputs["Object"], vlen.inputs[0])
    wave = n.new("ShaderNodeMath"); wave.operation = "MULTIPLY"; wave.inputs[1].default_value = 60.0; l.new(vlen.outputs["Value"], wave.inputs[0])
    fr = n.new("ShaderNodeMath"); fr.operation = "PINGPONG"; fr.inputs[1].default_value = 0.5; l.new(wave.outputs[0], fr.inputs[0])
    st = n.new("ShaderNodeMath"); st.operation = "GREATER_THAN"; st.inputs[1].default_value = 0.488; l.new(fr.outputs[0], st.inputs[0])
    k = n.new("ShaderNodeMath"); k.operation = "MULTIPLY"; k.inputs[1].default_value = 0.25; l.new(st.outputs[0], k.inputs[0])
    b.inputs["Emission Color"].default_value = (*CYAN, 1)
    l.new(k.outputs[0], b.inputs["Emission Strength"])
    rim, n2, l2 = mat("Cardbit Platform Glow")
    out = n2.get("Material Output")
    for nd in list(n2):
        if nd.type == "BSDF_PRINCIPLED":
            n2.remove(nd)
    em = n2.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (*CYAN, 1); em.inputs["Strength"].default_value = 6.0
    l2.new(em.outputs["Emission"], out.inputs["Surface"])
    side, n3, l3 = mat("Cardbit Platform Side")
    b3 = principled(n3)
    b3.inputs["Base Color"].default_value = (0.03, 0.05, 0.06, 1)
    b3.inputs["Metallic"].default_value = 0.9
    b3.inputs["Roughness"].default_value = 0.25
    return top, rim, side


def build_platform():
    """Cardbit's hover pad: a low dark disc with a cyan light band, the slab floats above it."""
    top, rim, side = platform_materials()
    R, Hh = 0.07, 0.008
    bpy.ops.mesh.primitive_cylinder_add(radius=R, depth=Hh, vertices=128, location=(0, 0, Hh / 2))
    base = bpy.context.active_object; base.name = "Platform"
    base.data.materials.append(side); base.data.materials.append(top)
    for poly in base.data.polygons:
        poly.material_index = 1 if poly.normal.z > 0.9 else 0
    bev = base.modifiers.new("bevel", "BEVEL"); bev.width = 0.0012; bev.segments = 3
    bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_torus_add(major_radius=R + 0.0004, minor_radius=0.0011, major_segments=192, minor_segments=12, location=(0, 0, Hh * 0.55))
    band = bpy.context.active_object; band.name = "PlatformGlow"
    band.data.materials.append(rim)
    band.visible_shadow = False


def add_plane(name, size_x, size_y, location, rotation, material):
    bpy.ops.mesh.primitive_plane_add(size=1, location=location, rotation=rotation)
    o = bpy.context.active_object
    o.name = name
    o.scale = (size_x, size_y, 1)
    o.data.materials.append(material)
    return o


# Outer holder sizes in metres (width, height, thickness, corner bevel), from the graders' published holder sizes,
# rounded. The label and card come from the photos, so the shape only has to match the holder's proportions.
SLAB_PROFILES = {
    "PSA": (0.0841, 0.1365, 0.0068, 0.0036),
    "CGC": (0.0889, 0.1397, 0.0076, 0.0048),
    "BGS": (0.0889, 0.1410, 0.0090, 0.0030),
    "SGC": (0.0857, 0.1403, 0.0070, 0.0036),
    "TAG": (0.0857, 0.1384, 0.0072, 0.0044),
}
SLAB_PROFILES["OTHER"] = SLAB_PROFILES["PSA"]


def slab_size(grader, photo_aspect):
    W, H, T, R = SLAB_PROFILES.get((grader or "").upper(), SLAB_PROFILES["OTHER"])
    # Trust the holder size, unless the photo is clearly a different shape (an unusual holder): then follow the photo
    # so the picture isn't stretched.
    if abs(photo_aspect / (W / H) - 1) > 0.06:
        W = H * photo_aspect
    return W, H, T, R


def build_slab(front, back, grader="PSA"):
    f_img, f_crop, f_aspect = front
    b_img, b_crop, _ = back
    W, H, T, R = slab_size(grader, f_aspect)
    print(f"[cardbit-slab] holder {grader}: {W * 1000:.1f} x {H * 1000:.1f} x {T * 1000:.1f} mm", flush=True)
    root = bpy.data.objects.new("Slab", None)
    bpy.context.scene.collection.objects.link(root)

    # acrylic shell (rounded block)
    bpy.ops.mesh.primitive_cube_add(size=1)
    shell = bpy.context.active_object
    shell.name = "SlabShell"
    shell.scale = (W, T, H)
    bpy.ops.object.transform_apply(scale=True)
    bev = shell.modifiers.new("bevel", "BEVEL"); bev.width = R; bev.segments = 10; bev.limit_method = "NONE"
    shell.data.materials.append(acrylic_material())
    shell.visible_shadow = False  # let light reach the photos inside the acrylic
    bpy.ops.object.shade_smooth()
    shell.parent = root

    # photos just inside the faces
    inset = T * 0.5 - 0.0009
    fm = photo_material("Slab Front Photo", f_img, f_crop, flip_x=False)
    bm = photo_material("Slab Back Photo", b_img, b_crop, flip_x=False)
    fp = add_plane("SlabFront", W - 0.0012, H - 0.0012, (0, -inset, 0), (math.radians(90), 0, 0), fm)
    bp = add_plane("SlabBack", W - 0.0012, H - 0.0012, (0, inset, 0), (math.radians(90), 0, math.radians(180)), bm)
    for p in (fp, bp):
        p.parent = root

    # frosted inner rim so the slab has real thickness edge-on
    bpy.ops.mesh.primitive_cube_add(size=1)
    rim = bpy.context.active_object
    rim.name = "SlabRim"
    rim.scale = (W - 0.0016, T - 0.0024, H - 0.0016)
    bpy.ops.object.transform_apply(scale=True)
    # remove front/back faces: keep only the sides
    import bmesh
    bm_ = bmesh.new(); bm_.from_mesh(rim.data)
    for face in list(bm_.faces):
        if abs(face.normal.y) > 0.9:
            bm_.faces.remove(face)
    bm_.to_mesh(rim.data); bm_.free()
    rim.data.materials.append(edge_material())
    rim.parent = root
    return root, W, H


def build_world_and_stage(H):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Cardbit World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*BG_DEEP, 1)
    bg.inputs["Strength"].default_value = 1.0

    floor = add_plane("Floor", 3, 3, (0, 0, 0), (0, 0, 0), floor_material())
    build_platform()
    wall = add_plane("Nebula", 3.2, 1.6, (0, 0.9, 0.6), (math.radians(90), 0, 0), backdrop_material())
    wall.visible_shadow = False

    # studio lights: soft key, cool fill, two cyan rims, top softbox
    def area(name, loc, size, energy, color, target=(0, 0, H * 0.62)):
        bpy.ops.object.light_add(type="AREA", location=loc)
        L = bpy.context.active_object
        L.name = name
        L.data.size = size
        L.data.energy = energy
        L.data.color = color
        d = (target[0] - loc[0], target[1] - loc[1], target[2] - loc[2])
        L.rotation_euler = vec_to_euler(d)
        return L

    area("Key", (-0.32, -0.42, 0.42), 0.35, 4, (1.0, 0.98, 0.96))
    area("Fill", (0.42, -0.32, 0.18), 0.4, 1.5, (0.85, 0.92, 1.0))
    area("RimL", (-0.30, 0.25, 0.20), 0.08, 5, CYAN)
    area("RimR", (0.30, 0.25, 0.20), 0.08, 4, (0.25, 0.35, 1.0))
    area("Top", (0, -0.05, 0.55), 0.5, 1.5, (1, 1, 1))
    # a tall thin strip whose reflection sweeps across the acrylic as the slab turns
    strip = area("Strip", (0.22, -0.36, 0.12), 0.5, 5, (1, 1, 1))
    strip.data.shape = "RECTANGLE"; strip.data.size = 0.03; strip.data.size_y = 0.6
    strip.visible_camera = False
    return floor


def vec_to_euler(d):
    from mathutils import Vector
    return Vector(d).to_track_quat("-Z", "Y").to_euler()


def setup_camera(H, size):
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 85
    cam_data.dof.use_dof = True
    cam_data.dof.aperture_fstop = 4.0
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    target = (0, 0, H * 0.5)
    cam.location = (0, -0.55, H * 1.85)
    cam.rotation_euler = vec_to_euler((target[0] - cam.location[0], target[1] - cam.location[1], target[2] - cam.location[2]))
    cam_data.dof.focus_distance = math.dist(cam.location, (0, 0, H * 0.6))
    scene.camera = cam
    scene.render.resolution_x = size
    scene.render.resolution_y = size


def animate(root, H, frames):
    """One full turn per loop. Eased so the front and back linger a little (speed 0.5x..1.5x).
    Frame `frames + 1` equals frame 1, so frames 1..frames loop seamlessly."""
    hover = H * 0.5 + 0.022
    for f in range(1, frames + 2):
        t = (f - 1) / frames
        ang = 2 * math.pi * t - 0.25 * math.sin(4 * math.pi * t)
        root.rotation_euler = (0, 0, ang)
        root.location = (0, 0, hover + 0.0025 * math.sin(2 * math.pi * t))
        root.keyframe_insert("rotation_euler", frame=f)
        root.keyframe_insert("location", frame=f)
    act = root.animation_data.action
    try:
        fcurves = act.fcurves
    except AttributeError:  # Blender 5 layered actions
        fcurves = [fc for layer in act.layers for strip in layer.strips for cb in strip.channelbags for fc in cb.fcurves]
    for fc in fcurves:
        for k in fc.keyframe_points:
            k.interpolation = "LINEAR"


def setup_render(args):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.samples = args.samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.006
    cy.use_denoising = True
    # tame fireflies on the acrylic edges (the main source of frame-to-frame shimmer)
    cy.sample_clamp_direct = 12.0
    cy.sample_clamp_indirect = 2.5
    scene.render.filter_size = 1.8
    cy.max_bounces = 10
    cy.transmission_bounces = 10
    cy.glossy_bounces = 6
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.blur_glossy = 1.0
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.film_transparent = False
    device = pick_device(args.device)
    cy.device = "GPU" if device != "CPU" else "CPU"
    if device != "CPU":
        # OpenImageDenoise (on the GPU) is steadier from frame to frame than OptiX's denoiser
        cy.denoiser = "OPENIMAGEDENOISE"
        if hasattr(cy, "denoising_use_gpu"):
            cy.denoising_use_gpu = True
    cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    cy.denoising_prefilter = "ACCURATE"
    if hasattr(cy, "denoising_quality"):
        cy.denoising_quality = "HIGH"
    print(f"[cardbit-slab] device={device}", flush=True)


def pick_device(want):
    want = want.upper()
    if want == "CPU":
        return "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except KeyError:
        return "CPU"
    for kind in (["OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"] if want == "AUTO" else [want]):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
        except TypeError:
            continue
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == kind
            return kind
    return "CPU"


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)
    reset()
    front = load_trimmed(args.front, "front")
    back = load_trimmed(args.back, "back")
    root, W, H = build_slab(front, back, args.grader)
    build_world_and_stage(H)
    setup_camera(H, args.size)
    frames = int(round(args.seconds * args.fps))
    animate(root, H, frames)
    setup_render(args)
    scene = bpy.context.scene
    scene.render.fps = args.fps

    # poster (front view, frame 1)
    scene.frame_set(1)
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 90
    scene.render.filepath = os.path.join(args.out, "poster.jpg")
    bpy.ops.render.render(write_still=True)
    print("[cardbit-slab] poster done", flush=True)
    if args.still_only:
        return
    if args.frames:
        scene.render.image_settings.file_format = "PNG"
        for f in [int(x) for x in args.frames.split(",")]:
            scene.frame_set(f)
            scene.render.filepath = os.path.join(args.out, f"frame_{f:04d}.png")
            bpy.ops.render.render(write_still=True)
        return

    scene.frame_start = 1
    scene.frame_end = frames
    try:
        scene.render.image_settings.media_type = "VIDEO"  # Blender 5+
    except (AttributeError, TypeError):
        pass
    scene.render.image_settings.file_format = "FFMPEG"
    ff = scene.render.ffmpeg
    ff.format = "MPEG4"
    ff.codec = "H264"
    ff.constant_rate_factor = "HIGH"
    ff.ffmpeg_preset = "GOOD"
    ff.gopsize = args.fps
    try:
        scene.render.image_settings.color_management = "FOLLOW_SCENE"
    except Exception:
        pass
    ff.audio_codec = "NONE"
    scene.render.filepath = os.path.join(args.out, "turntable.mp4")
    scene.render.use_file_extension = False
    bpy.ops.render.render(animation=True)
    print("[cardbit-slab] video done", flush=True)


if __name__ == "__main__":
    main()
