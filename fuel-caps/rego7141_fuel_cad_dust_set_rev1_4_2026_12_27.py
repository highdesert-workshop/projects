#!/usr/bin/env python3
"""
Artifact: rego7141_fuel_cad_rego7141_dust_set_rev1_4_2026_12_10.py
Purpose:  Generate REV 1.4 center-pivoted 2-color flush-inlay binary STLs + M3 shoulder sleeve:
            1a) rego7141_fuel_cad_rego7141f_hose_plug_body_rev1_4_2026_12_10.stl
            1b) rego7141_fuel_cad_rego7141f_hose_plug_inlay_rev1_4_2026_12_10.stl
            2a) rego7141_fuel_cad_rego7141m_tank_cap_body_rev1_4_2026_12_10.stl
            2b) rego7141_fuel_cad_rego7141m_tank_cap_inlay_rev1_4_2026_12_10.stl
            3)  rego7141_fuel_cad_rego7141_m3_shoulder_sleeve_rev1_4_2026_12_10.stl (print 2x)
Changes:  - Steepens only the downward-facing (-Z overhang) ACME clearance flank from 14.5 deg
            to 32.0 deg on BOTH 7141F male plug and 7141M female cap (shaves curling overhang
            lip strictly inside plastic tooth; upper 14.5 deg load flank, 5.08 mm pitch, and all
            major/minor diameters remain 100% locked to REV 1.3).
          - Smooths 7141M bottom internal thread-relief ceiling transition from 13.2 deg to
            32.0 deg so the first internal female thread turn prints cleanly without supports.
          - All REV 1.3 M3 pivot, 5.75 mm AF Nyloc hex trap, shoulder sleeve, and arched
            'N123AB' 0.68 mm flush inlay coordinates remain locked 1-to-1.
"""

import os
import struct
import time
import numpy as np
from skimage.measure import marching_cubes

VOXEL_PITCH   = 0.15      # mm grid resolution for caps
SLEEVE_PITCH  = 0.10      # mm fine grid resolution for M3 shoulder sleeve
ASA_SCALE     = 1.000     # Keep 1.000 when using Snorca Filament Shrinkage

# Shared 8-Scallop Grip Parameters (Locked)
KNOB_R_AVG    = 21.75     # mm (43.5 mm mean diameter)
KNOB_R_AMP    = 1.25      # mm (46.0 mm major OD / 41.0 mm root OD)
N_SCALLOPS    = 8

# Center M3 x 12 mm Pivot & Internal DIN 985 Nyloc Hex Trap (Locked from REV 1.3)
BASE_FLOOR_Z  = 7.50      # mm
PIVOT_WEB_Z   = 3.00      # mm solid web thickness under Nyloc nut (4.50 mm deep hex pocket)
M3_CLEAR_R    = 1.65      # 3.30 mm ID through-hole in cap web
HEX_INRADIUS  = 2.875     # 5.75 mm across-flats internal hex trap for 5.50 mm M3 Nyloc nut

# Top-Hat ASA Shoulder Sleeve (Locked from REV 1.3)
SLEEVE_FLG_R  = 5.75      # 11.50 mm flange OD
SLEEVE_FLG_H  = 2.10      # mm flange thickness
SLEEVE_BRL_R  = 3.00      # 6.00 mm shoulder barrel OD (fits 6.40 mm TPU eye)
SLEEVE_TOT_H  = 4.75      # 2.10 + 2.65 mm barrel (+0.25 mm axial free play for 2.40 mm TPU)
SLEEVE_BORE_R = 1.625     # 3.25 mm M3 slip bore

# Arched Z=0 Flush Multi-Color Inlay ('N123AB', Locked from REV 1.3)
INLAY_DEPTH   = 0.68      # mm (0.20 mm first layer + four 0.12 mm layers)
ARC_RADIUS    = 13.25     # mm centerline arch radius
GLYPH_SCALE   = 0.78      # 5.80 mm total character height
STROKE_HALF   = 0.60      # mm (1.20 mm uniform block stroke)

# 1-1/4"-5 RH ACME Thread Constants (REV 1.4 Asymmetric FDM Overhang Optimization)
PITCH         = 5.08      # mm (5 TPI)
TAN_14_5      = np.tan(np.deg2rad(14.5))  # Upper (+Z supported) standard ACME flank
TAN_OVERHANG  = np.tan(np.deg2rad(32.0))  # Lower (-Z overhang) 32-deg self-supporting flank

# Part A: 7141F Hose Dust Plug (Male ACME, Locked Diameters)
PLUG_KNOB_H   = 14.50
PLUG_BOSS_Z0  = 13.50
PLUG_TOTAL_H  = 30.50
PLUG_BORE_R   = 9.50      # 19.0 mm ID flat-bottom check-pin clearance bore
M_MAJOR_R     = 15.625    # 31.25 mm OD
M_MINOR_R     = 13.025    # 26.05 mm root OD
M_CREST_W     = 1.75      # mm nominal axial crest reference

# Part B: 7141M Tank Dust Cap (Female ACME, Locked Diameters)
CAP_TOTAL_H    = 25.50
CAP_RELIEF_TOP = 9.50     # Bottom thread relief reference Z
F_MAJOR_R      = 16.175   # 32.35 mm major root ID
F_MINOR_R      = 13.625   # 27.25 mm minor crest ID
F_VALLEY_W     = 1.75     # mm axial valley flat


def write_binary_stl(filepath, verts, faces):
    v0 = verts[faces[:, 0]]
    v1 = verts[faces[:, 1]]
    v2 = verts[faces[:, 2]]
    normals = np.cross(v1 - v0, v2 - v0)
    norms = np.linalg.norm(normals, axis=1, keepdims=True)
    normals = np.divide(normals, np.maximum(norms, 1e-12))

    header = b"N123AB RegO 7141 ACME Dust Set REV 1.4 FDM32".ljust(80, b"\0")
    stl_dtype = np.dtype([
        ("normal", "<f4", (3,)),
        ("v0",     "<f4", (3,)),
        ("v1",     "<f4", (3,)),
        ("v2",     "<f4", (3,)),
        ("attr",   "<u2"),
    ])
    data = np.empty(faces.shape[0], dtype=stl_dtype)
    data["normal"] = normals
    data["v0"] = v0
    data["v1"] = v1
    data["v2"] = v2
    data["attr"] = 0

    with open(filepath, "wb") as f:
        f.write(header)
        f.write(struct.pack("<I", faces.shape[0]))
        f.write(data.tobytes())


def make_grid(xy_half, z_max, pitch):
    pad = 1.50  # Exact multiple of 0.15 and 0.10 mm pitches so Z=0.00 is an exact grid node
    xs = np.arange(-xy_half - pad, xy_half + pad + pitch, pitch, dtype=np.float32)
    ys = np.arange(-xy_half - pad, xy_half + pad + pitch, pitch, dtype=np.float32)
    zs = np.arange(-pad, z_max + pad + pitch, pitch, dtype=np.float32)
    return np.meshgrid(xs, ys, zs, indexing="ij")


# ==============================================================================
# 2D VECTOR GLYPHS & ARCHED 'N123AB' LAYOUT + EXACT HEXAGON SDF
# ==============================================================================
def sd_seg_2d(px, py, ax, ay, bx, by):
    pax, pay = px - ax, py - ay
    bax, bay = bx - ax, by - ay
    h = np.clip((pax * bax + pay * bay) / (bax * bax + bay * bay), 0.0, 1.0)
    return np.hypot(pax - bax * h, pay - bay * h)


def sd_arc_2d(px, py, cx, cy, radius, deg_start, deg_end):
    mid = np.deg2rad(0.5 * (deg_start + deg_end))
    half = np.deg2rad(0.5 * (deg_end - deg_start))
    dx, dy = px - cx, py - cy
    cm, sm = np.cos(mid), np.sin(mid)
    qx = dx * cm + dy * sm
    qy = np.abs(-dx * sm + dy * cm)
    ch, sh = np.cos(half), np.sin(half)
    in_sector = (-qx * sh + qy * ch) < 0.0
    d_circle = np.abs(np.hypot(qx, qy) - radius)
    d_tip = np.hypot(qx - radius * ch, qy - radius * sh)
    return np.where(in_sector, d_circle, d_tip)


def glyph_N(px, py):
    d1 = sd_seg_2d(px, py, -1.60, -2.95, -1.60,  2.95)
    d2 = sd_seg_2d(px, py,  1.60, -2.95,  1.60,  2.95)
    d3 = sd_seg_2d(px, py, -1.60,  2.95,  1.60, -2.95)
    return np.minimum(np.minimum(d1, d2), d3)


def glyph_5(px, py):
    d_top = sd_seg_2d(px, py, -1.60,  2.95,  1.55,  2.95)
    d_ul  = sd_seg_2d(px, py, -1.60,  0.20, -1.60,  2.95)
    d_mid = sd_seg_2d(px, py, -1.60,  0.20,  0.025, 0.20)
    d_arc = sd_arc_2d(px, py,  0.025, -1.375, 1.575, -90.0, 90.0)
    d_bot = sd_seg_2d(px, py, -1.60, -2.95,  0.025, -2.95)
    return np.minimum(np.minimum(np.minimum(d_top, d_ul), np.minimum(d_mid, d_arc)), d_bot)


def glyph_0(px, py):
    return np.abs(sd_seg_2d(px, py, 0.0, -1.35, 0.0, 1.35) - 1.60)


def glyph_T(px, py):
    d_top  = sd_seg_2d(px, py, -1.70,  2.95, 1.70, 2.95)
    d_stem = sd_seg_2d(px, py,  0.00, -2.95, 0.00, 2.95)
    return np.minimum(d_top, d_stem)


def glyph_G(px, py):
    d_top_arc = sd_arc_2d(px, py,  0.00,  1.25, 1.70,   35.0, 180.0)
    d_left    = sd_seg_2d(px, py, -1.70, -1.25, -1.70,  1.25)
    d_bot_arc = sd_arc_2d(px, py,  0.00, -1.25, 1.70, -180.0,   0.0)
    d_riser   = sd_seg_2d(px, py,  1.70, -1.25,  1.70, -0.35)
    d_bar     = sd_seg_2d(px, py,  0.65, -0.35,  1.70, -0.35)
    return np.minimum(
        np.minimum(np.minimum(d_top_arc, d_left), np.minimum(d_bot_arc, d_riser)),
        d_bar,
    )


def sdf_rego7141_arch_2d(X, Y):
    tx = -X[:, :, 0]
    ty =  Y[:, :, 0]

    angles_and_glyphs = [
        (-55.0, glyph_N),
        (-33.0, glyph_5),
        (-11.0, glyph_0),
        ( 11.0, glyph_5),
        ( 33.0, glyph_T),
        ( 55.0, glyph_G),
    ]

    d_centerline = np.full_like(tx, 1e6)
    for deg, fn in angles_and_glyphs:
        a = np.deg2rad(deg)
        sa, ca = np.sin(a), np.cos(a)
        dx = tx - ARC_RADIUS * sa
        dy = ty - ARC_RADIUS * ca
        gx = (dx * ca - dy * sa) / GLYPH_SCALE
        gy = (dx * sa + dy * ca) / GLYPH_SCALE
        d_centerline = np.minimum(d_centerline, fn(gx, gy) * GLYPH_SCALE)

    return d_centerline - STROKE_HALF


def sd_hex_2d(px, py, r_in):
    kx, ky, kz = -0.866025404, 0.5, 0.577350269
    qx = np.abs(px)
    qy = np.abs(py)
    dot_k = np.minimum(kx * qx + ky * qy, 0.0)
    qx = qx - 2.0 * dot_k * kx
    qy = qy - 2.0 * dot_k * ky
    qx = qx - np.clip(qx, -kz * r_in, kz * r_in)
    qy = qy - r_in
    sign_y = np.where(qy < 0.0, -1.0, 1.0)
    return np.hypot(qx, qy) * sign_y


def sdf_center_m3_pivot_cutout(X, Y, R, Z):
    d_m3_hole = np.maximum(R - M3_CLEAR_R, Z - (BASE_FLOOR_Z + 1.0))
    d_hex_2d = sd_hex_2d(X[:, :, 0], Y[:, :, 0], HEX_INRADIUS)[:, :, np.newaxis]
    d_hex_chamf = d_hex_2d - np.maximum(0.0, Z - (BASE_FLOOR_Z - 0.35))
    d_hex_pocket = np.maximum(d_hex_chamf, np.maximum(PIVOT_WEB_Z - Z, Z - (BASE_FLOOR_Z + 1.0)))
    return np.minimum(d_m3_hole, d_hex_pocket)


# ==============================================================================
# PAIRED BODY + INLAY & SHOULDER SLEEVE SDF BUILDERS (REV 1.4)
# ==============================================================================
def sdf_scalloped_knob(r, theta, z, z_bot, z_top):
    r_lobe = KNOB_R_AVG + KNOB_R_AMP * np.cos(N_SCALLOPS * theta)
    d_rad = r - r_lobe
    d_z = np.maximum(z_bot - z, z - z_top)
    d_cyl = np.maximum(d_rad, d_z)
    d_chamf_bot = (r - (r_lobe - 0.8) + (z_bot - z)) / np.sqrt(2.0)
    d_chamf_top = (r - (r_lobe - 0.8) + (z - z_top)) / np.sqrt(2.0)
    return np.maximum(np.maximum(d_cyl, d_chamf_bot), d_chamf_top)


def build_7141f_hose_plug_pair(pitch):
    X, Y, Z = make_grid(24.0, PLUG_TOTAL_H, pitch)
    R = np.hypot(X, Y)
    THETA = np.arctan2(Y, X)

    d_knob = sdf_scalloped_knob(R, THETA, Z, 0.0, PLUG_KNOB_H)

    phase = ((Z - 2.50) - (THETA / (2.0 * np.pi)) * PITCH) % PITCH
    # Asymmetric FDM ACME male tooth:
    #   - Lower (-Z overhang) flank ramps from locked root at 32.0 deg (~0.80 mm flat crest left).
    #   - Upper (+Z supported) flank keeps exact 14.5 deg ACME angle.
    phase_root_bot = 0.5 * PITCH - 0.5 * M_CREST_W - (M_MAJOR_R - M_MINOR_R) * TAN_14_5
    r_lower_m = M_MINOR_R + np.maximum(0.0, phase - phase_root_bot) / TAN_OVERHANG
    r_upper_m = M_MAJOR_R - np.maximum(0.0, (phase - 0.5 * PITCH) - 0.5 * M_CREST_W) / TAN_14_5
    r_acme_m = np.clip(np.minimum(r_lower_m, r_upper_m), M_MINOR_R, M_MAJOR_R)

    r_env_m = np.minimum(M_MAJOR_R, M_MINOR_R + 0.8 + (PLUG_TOTAL_H - Z))
    r_thread_m = np.minimum(r_acme_m, r_env_m)
    d_boss = np.maximum(R - r_thread_m, np.maximum(PLUG_BOSS_Z0 - Z, Z - PLUG_TOTAL_H))

    d_solid = np.minimum(d_knob, d_boss)
    r_bore = np.maximum(PLUG_BORE_R, PLUG_BORE_R + (Z - (PLUG_TOTAL_H - 1.0)))
    d_bore = np.maximum(R - r_bore, BASE_FLOOR_Z - Z)
    d_pivot = sdf_center_m3_pivot_cutout(X, Y, R, Z)

    d_part = np.maximum(np.maximum(d_solid, -d_bore), -d_pivot)

    d_text_2d = sdf_rego7141_arch_2d(X, Y)[:, :, np.newaxis]
    d_cutout = np.maximum(d_text_2d, Z - INLAY_DEPTH)
    sdf_body = np.maximum(d_part, -d_cutout)

    d_inlay_slab = np.maximum(d_text_2d, np.maximum(-Z, Z - INLAY_DEPTH))
    sdf_inlay = np.maximum(d_part, d_inlay_slab)

    origin = np.array([-24.0 - 1.50, -24.0 - 1.50, -1.50], dtype=np.float32)
    return sdf_body, sdf_inlay, origin


def build_7141m_tank_cap_pair(pitch):
    X, Y, Z = make_grid(24.0, CAP_TOTAL_H, pitch)
    R = np.hypot(X, Y)
    THETA = np.arctan2(Y, X)

    d_outer = sdf_scalloped_knob(R, THETA, Z, 0.0, CAP_TOTAL_H)

    phase = ((Z - 2.50) - (THETA / (2.0 * np.pi)) * PITCH) % PITCH
    dist_valley = np.abs(phase - 0.5 * PITCH)
    # Asymmetric FDM ACME female internal tooth:
    #   - phase <= 0.5 * PITCH is +Z supported upper tooth flank (14.5 deg).
    #   - phase >  0.5 * PITCH is -Z overhang lower tooth flank (32.0 deg; ~1.08 mm flat crest).
    flank_tan_f = np.where(phase <= 0.5 * PITCH, TAN_14_5, TAN_OVERHANG)
    r_acme_f = np.clip(
        F_MAJOR_R - np.maximum(0.0, dist_valley - 0.5 * F_VALLEY_W) / flank_tan_f,
        F_MINOR_R,
        F_MAJOR_R,
    )
    # 32.0-deg self-supporting bottom relief groove transition (Z = 8.30..9.89 mm)
    r_relief_cone = F_MAJOR_R - np.maximum(0.0, Z - (CAP_RELIEF_TOP - 1.20)) / TAN_OVERHANG
    r_cav = np.maximum(r_acme_f, r_relief_cone)
    r_mouth_chamf = F_MINOR_R + (Z - (CAP_TOTAL_H - (F_MAJOR_R - F_MINOR_R + 0.4)))
    r_cav = np.maximum(r_cav, r_mouth_chamf)

    d_cavity = np.maximum(R - r_cav, BASE_FLOOR_Z - Z)
    d_pivot = sdf_center_m3_pivot_cutout(X, Y, R, Z)

    d_part = np.maximum(np.maximum(d_outer, -d_cavity), -d_pivot)

    d_text_2d = sdf_rego7141_arch_2d(X, Y)[:, :, np.newaxis]
    d_cutout = np.maximum(d_text_2d, Z - INLAY_DEPTH)
    sdf_body = np.maximum(d_part, -d_cutout)

    d_inlay_slab = np.maximum(d_text_2d, np.maximum(-Z, Z - INLAY_DEPTH))
    sdf_inlay = np.maximum(d_part, d_inlay_slab)

    origin = np.array([-24.0 - 1.50, -24.0 - 1.50, -1.50], dtype=np.float32)
    return sdf_body, sdf_inlay, origin


def build_m3_shoulder_sleeve(pitch):
    X, Y, Z = make_grid(7.0, SLEEVE_TOT_H, pitch)
    R = np.hypot(X, Y)

    d_flg_cyl = np.maximum(R - SLEEVE_FLG_R, np.maximum(-Z, Z - SLEEVE_FLG_H))
    d_flg_c0  = (R - (SLEEVE_FLG_R - 0.30) - Z) / np.sqrt(2.0)
    d_flg_c1  = (R - (SLEEVE_FLG_R - 0.30) + (Z - SLEEVE_FLG_H)) / np.sqrt(2.0)
    d_flange  = np.maximum(np.maximum(d_flg_cyl, d_flg_c0), d_flg_c1)

    d_brl_cyl = np.maximum(R - SLEEVE_BRL_R, np.maximum(-Z, Z - SLEEVE_TOT_H))
    d_brl_c1  = (R - (SLEEVE_BRL_R - 0.25) + (Z - SLEEVE_TOT_H)) / np.sqrt(2.0)
    d_barrel  = np.maximum(d_brl_cyl, d_brl_c1)

    d_outer = np.minimum(d_flange, d_barrel)
    sdf = np.maximum(d_outer, -(R - SLEEVE_BORE_R))
    origin = np.array([-7.0 - 1.50, -7.0 - 1.50, -1.50], dtype=np.float32)
    return sdf, origin


def export_pair(name, builder_fn, body_filename, inlay_filename):
    t0 = time.time()
    print(f"[{name}] Evaluating paired Body + Arched Inlay SDF at {VOXEL_PITCH:.2f} mm pitch...")
    sdf_body, sdf_inlay, origin = builder_fn(VOXEL_PITCH)

    out_dir = os.path.expanduser("~/Downloads")
    os.makedirs(out_dir, exist_ok=True)

    verts_b, faces_b, _, _ = marching_cubes(
        sdf_body, level=0.0, spacing=(VOXEL_PITCH, VOXEL_PITCH, VOXEL_PITCH), gradient_direction="ascent"
    )
    verts_b += origin
    z_floor = verts_b[:, 2].min()
    verts_b[:, 2] -= z_floor
    if ASA_SCALE != 1.0:
        verts_b *= ASA_SCALE

    write_binary_stl(os.path.join(out_dir, body_filename), verts_b, faces_b)
    ext_b = verts_b.max(axis=0) - verts_b.min(axis=0)
    print(f"  -> Body : {body_filename} ({faces_b.shape[0]:,} tris | "
          f"X={ext_b[0]:.2f}, Y={ext_b[1]:.2f}, Z={ext_b[2]:.2f} mm)")

    verts_i, faces_i, _, _ = marching_cubes(
        sdf_inlay, level=0.0, spacing=(VOXEL_PITCH, VOXEL_PITCH, VOXEL_PITCH), gradient_direction="ascent"
    )
    verts_i += origin
    verts_i[:, 2] -= z_floor
    if ASA_SCALE != 1.0:
        verts_i *= ASA_SCALE

    write_binary_stl(os.path.join(out_dir, inlay_filename), verts_i, faces_i)
    ext_i = verts_i.max(axis=0) - verts_i.min(axis=0)
    print(f"  -> Inlay: {inlay_filename} ({faces_i.shape[0]:,} tris | "
          f"X={ext_i[0]:.2f}, Y={ext_i[1]:.2f}, Z={ext_i[2]:.2f} mm)")
    print(f"[{name}] Done in {time.time() - t0:.1f}s\n")


def export_sleeve(out_filename):
    t0 = time.time()
    print(f"[M3 Shoulder Sleeve] Evaluating SDF at {SLEEVE_PITCH:.2f} mm pitch...")
    sdf, origin = build_m3_shoulder_sleeve(SLEEVE_PITCH)
    verts, faces, _, _ = marching_cubes(
        sdf, level=0.0, spacing=(SLEEVE_PITCH, SLEEVE_PITCH, SLEEVE_PITCH), gradient_direction="ascent"
    )
    verts += origin
    verts[:, 2] -= verts[:, 2].min()
    if ASA_SCALE != 1.0:
        verts *= ASA_SCALE

    out_path = os.path.join(os.path.expanduser("~/Downloads"), out_filename)
    write_binary_stl(out_path, verts, faces)
    ext = verts.max(axis=0) - verts.min(axis=0)
    print(f"  -> Sleeve: {out_filename} ({faces.shape[0]:,} tris | "
          f"X={ext[0]:.2f}, Y={ext[1]:.2f}, Z={ext[2]:.2f} mm | {time.time() - t0:.1f}s)\n")


if __name__ == "__main__":
    export_pair(
        "7141F Hose Plug REV 1.4",
        build_7141f_hose_plug_pair,
        "rego7141_fuel_cad_rego7141f_hose_plug_body_rev1_4_2026_12_10.stl",
        "rego7141_fuel_cad_rego7141f_hose_plug_inlay_rev1_4_2026_12_10.stl",
    )
    export_pair(
        "7141M Tank Cap REV 1.4",
        build_7141m_tank_cap_pair,
        "rego7141_fuel_cad_rego7141m_tank_cap_body_rev1_4_2026_12_10.stl",
        "rego7141_fuel_cad_rego7141m_tank_cap_inlay_rev1_4_2026_12_10.stl",
    )
    export_sleeve("rego7141_fuel_cad_rego7141_m3_shoulder_sleeve_rev1_4_2026_12_10.stl")
