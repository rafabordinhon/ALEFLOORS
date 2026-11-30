# Regenerates assets/images/tour/ from the AI photos (not in Git): python3 tools/make-tour-images.py <photos dir> assets/images/tour
# Needs opencv-python-headless. Photos: living/kitchen/pool/garage (+ -m for phones), *-before = bare concrete edits.
"""Builds the home tour images: for each room, the finished photo, the 'before' (bare concrete) aligned to it,
and the floor mask. Output: assets/images/tour/<room>[-m].webp, -before.webp, -mask.webp
usage: python3 make_tour.py rooms_dir out_dir"""
import sys
import cv2
import numpy as np

ROOMS, OUT = sys.argv[1], sys.argv[2]

def sift_h(ref, img, frac):
    def feats(im):
        g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
        m = np.zeros(g.shape, np.uint8)
        m[: int(g.shape[0] * frac)] = 255
        return cv2.SIFT_create(6000).detectAndCompute(g, m)
    kr, dr = feats(ref)
    ki, di = feats(img)
    mt = cv2.FlannBasedMatcher(dict(algorithm=1, trees=5), dict(checks=64)).knnMatch(di, dr, k=2)
    good = [a for a, b in mt if a.distance < 0.7 * b.distance]
    src = np.float32([ki[a.queryIdx].pt for a in good]).reshape(-1, 1, 2)
    dst = np.float32([kr[a.trainIdx].pt for a in good]).reshape(-1, 1, 2)
    H, inl = cv2.findHomography(src, dst, cv2.RANSAC, 3.0)
    return H, int(inl.sum())

def warp(ref, img, frac):
    """img warped onto ref's frame + a mask of where it has real pixels"""
    h, w = ref.shape[:2]
    if img.shape == ref.shape and np.abs(img.astype(int) - ref.astype(int)).mean() < 0.5:
        return img, (0, h, 0, w)
    H, n = sift_h(ref, img, frac)
    out = cv2.warpPerspective(img, H, (w, h), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)
    ih, iw = img.shape[:2]
    c = cv2.perspectiveTransform(np.float32([[0, 0], [iw, 0], [iw, ih], [0, ih]]).reshape(-1, 1, 2), H).reshape(-1, 2)
    rect = (int(np.ceil(max(c[0, 1], c[1, 1], 0))) + 2, int(min(c[2, 1], c[3, 1], h)) - 2,
            int(np.ceil(max(c[0, 0], c[3, 0], 0))) + 2, int(min(c[1, 0], c[2, 0], w)) - 2)
    print(f"   aligned ({n} inliers), covers y {rect[0]}-{rect[1]} x {rect[2]}-{rect[3]} of {w}x{h}")
    return out, rect

def inner_rect(valid, aspect=None):
    """largest-ish axis-aligned rectangle inside the valid area (the warp is close to a similarity)"""
    v = cv2.erode(valid, np.ones((9, 9), np.uint8)) > 0
    rows = np.where(v.mean(axis=1) > 0.999)[0]
    cols = np.where(v.mean(axis=0) > 0.999)[0]
    if len(rows) == 0 or len(cols) == 0:
        y0, y1, x0, x1 = 0, v.shape[0], 0, v.shape[1]
    else:
        y0, y1, x0, x1 = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1
    # shrink until fully valid
    while not v[y0:y1, x0:x1].all():
        y0 += 2; y1 -= 2; x0 += 1; x1 -= 1
    return y0, y1, x0, x1

def floor_mask(after, before, thr, low_sat):
    h, w = after.shape[:2]
    la = cv2.cvtColor(cv2.GaussianBlur(after, (0, 0), 3), cv2.COLOR_BGR2LAB).astype(float)
    lb = cv2.cvtColor(cv2.GaussianBlur(before, (0, 0), 3), cv2.COLOR_BGR2LAB).astype(float)
    m = (np.sqrt(((la - lb) ** 2).sum(axis=2)) > thr).astype(np.uint8) * 255
    if low_sat:   # pool deck: keep the grey/beige deck, drop water, plants and sky
        sa = cv2.cvtColor(cv2.GaussianBlur(after, (0, 0), 2), cv2.COLOR_BGR2HSV)[..., 1]
        sb = cv2.cvtColor(cv2.GaussianBlur(before, (0, 0), 2), cv2.COLOR_BGR2HSV)[..., 1]
        m[(sa > 70) | (sb > 70)] = 0
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, k, iterations=3)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, k, iterations=2)
    # keep the pieces that touch the bottom edge (the floor runs to the viewer)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m)
    keep = np.zeros_like(m)
    bottom = set(np.unique(lab[-3:, :])) - {0}
    for i in range(1, n):
        if i in bottom and stats[i, cv2.CC_STAT_AREA] > 0.02 * w * h:
            keep[lab == i] = 255
    inv = cv2.bitwise_not(keep)
    n2, lab2, stats2, _ = cv2.connectedComponentsWithStats(inv)
    for i in range(1, n2):
        if stats2[i, cv2.CC_STAT_AREA] < 0.01 * w * h:
            keep[lab2 == i] = 255
    return keep

def save(img, path, q=80):
    cv2.imwrite(path, img, [cv2.IMWRITE_WEBP_QUALITY, q])

# room, format, ref (finished photo frame), after source, before source, feature fraction, low-sat mask, output size
JOBS = [
    ("living", "", "living.png", "living.png", "living-before.png", 0.6, False, (1600, 1000)),
    ("kitchen", "", "kitchen.png", "kitchen-flake.png", "kitchen-before.png", 0.6, False, (1600, 1000)),
    ("pool", "", "pool.png", "pool.png", "pool-before.png", 0.6, True, (1600, 1000)),
    ("garage", "", "garage.png", "garage.png", "garage-before.png", 0.55, False, (1600, 1000)),
    ("living", "-m", "living-m.png", "living-m.png", "living-m-before.png", 0.45, False, None),
    ("kitchen", "-m", "kitchen-m.png", "kitchen-m-flake.png", "kitchen-m-before.png", 0.45, False, None),
    ("pool", "-m", "pool-m.png", "pool-m.png", "pool-m-before.png", 0.45, True, None),
    ("garage", "-m", "garage-m.png", "garage-m.png", "garage-m-before.png", 0.45, False, None),
]
only = sys.argv[3:]
for room, fmt, ref_p, after_p, before_p, frac, low_sat, size in JOBS:
    name = room + fmt
    if only and name not in only:
        continue
    print(name)
    ref = cv2.imread(f"{ROOMS}/{ref_p}")
    after, ra = warp(ref, cv2.imread(f"{ROOMS}/{after_p}"), frac)
    before, rb = warp(ref, cv2.imread(f"{ROOMS}/{before_p}"), frac)
    y0, y1, x0, x1 = max(ra[0], rb[0]), min(ra[1], rb[1]), max(ra[2], rb[2]), min(ra[3], rb[3])
    after, before = after[y0:y1, x0:x1], before[y0:y1, x0:x1]
    h, w = after.shape[:2]
    if size:   # desktop: cover-crop to 16:10
        tw, th = size
        s = max(tw / w, th / h)
        nw, nh = int(round(w * s)), int(round(h * s))
        ox, oy = (nw - tw) // 2, (nh - th) // 2
        after = cv2.resize(after, (nw, nh), interpolation=cv2.INTER_AREA)[oy:oy + th, ox:ox + tw]
        before = cv2.resize(before, (nw, nh), interpolation=cv2.INTER_AREA)[oy:oy + th, ox:ox + tw]
    else:      # phones: 780 wide, height as it comes
        nh = int(round(h * 780 / w)) // 2 * 2
        after = cv2.resize(after, (780, nh), interpolation=cv2.INTER_AREA)
        before = cv2.resize(before, (780, nh), interpolation=cv2.INTER_AREA)
    mask = floor_mask(after, before, 14, low_sat)
    mask = cv2.GaussianBlur(mask, (0, 0), 4)
    mh, mw = mask.shape[0] // 2, mask.shape[1] // 2
    save(after, f"{OUT}/{name}.webp", 80)
    save(before, f"{OUT}/{name}-before.webp", 78)
    save(cv2.resize(mask, (mw, mh), interpolation=cv2.INTER_AREA), f"{OUT}/{name}-mask.webp", 85)
    print(f"   {after.shape[1]}x{after.shape[0]}  floor {mask.mean() / 255:.2f}")
