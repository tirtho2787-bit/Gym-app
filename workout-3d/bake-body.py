"""Sculpts the athlete from smooth shapes and writes src/body.js. Units are metres, +Y up, facing +Z. Needs numpy and scikit-image."""
import base64
import numpy as np
from skimage.measure import marching_cubes

STEP = .0125
D = 2 ** -.5
SH = np.array([.185, 1.43, -.01]); DIR = np.array([D, -D, 0]); PALM = np.array([-D, -D, 0])
EL = SH + DIR * .29; WR = EL + DIR * .26

lo, hi = np.array([-.75, -.03, -.2]), np.array([.75, 1.85, .24])
ax = [np.arange(lo[i], hi[i], STEP) for i in range(3)]
X, Y, Z = np.meshgrid(*ax, indexing='ij')
P = np.stack([np.abs(X), Y, Z], -1)  # both sides at once

def ell(c, r):
    q = P - np.array(c); r = np.array(r)
    a = np.linalg.norm(q / r, axis=-1); b = np.linalg.norm(q / r ** 2, axis=-1)
    return a * (a - 1) / np.maximum(b, 1e-6)
def cone(a, b, ra, rb):
    a, b = np.array(a), np.array(b); d = b - a
    t = np.clip(((P - a) @ d) / (d @ d), 0, 1)
    return np.linalg.norm(P - a - t[..., None] * d, axis=-1) - (ra + (rb - ra) * t)
def join(a, b, k):
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k / 4

arm = lambda s, palm=0, z=0: SH + DIR * s + PALM * palm + np.array([0, 0, z])
parts = [
    (ell((0, .955, 0), (.150, .105, .102)), .03), (ell((0, 1.09, .004), (.122, .16, .088)), .05),
    (ell((0, 1.29, -.012), (.150, .185, .108)), .05), (ell((.105, 1.29, -.035), (.062, .135, .066)), .035),
    (ell((.075, 1.365, .050), (.098, .075, .040)), .055), (cone((.02, 1.505, -.025), (.15, 1.455, -.018), .045, .042), .05),
    (cone((0, 1.42, -.02), (0, 1.58, .0), .062, .054), .03), (ell((0, 1.69, .008), (.074, .108, .092)), .02),
    (ell((0, 1.625, .036), (.054, .05, .058)), .03), (ell((0, 1.662, .1), (.012, .02, .014)), .02),
    (ell((.074, 1.675, 0), (.012, .028, .018)), .01),
    (ell((.196, 1.425, -.01), (.064, .066, .064)), .03), (cone(arm(0), arm(.28), .052, .040), .02),
    (cone(arm(.10, 0, .018), arm(.20, 0, .018), .036, .034), .02), (cone(arm(.08, 0, -.02), arm(.19, 0, -.016), .036, .032), .02),
    (cone(arm(.27), arm(.35), .038, .044), .02), (cone(arm(.35), arm(.545), .043, .027), .02),
    (cone(arm(.56), arm(.625), .030, .034), .02), (cone(arm(.60, 0, -.018), arm(.635, 0, -.02), .026, .022), .01), (cone(arm(.60, 0, .018), arm(.635, 0, .02), .026, .022), .01),
    *[(cone(arm(.64, .004, z), arm(.715 - abs(z) * .5, .012, z * 1.1), .0125, .010), .008) for z in (-.030, -.010, .010, .030)],
    (cone(arm(.575, .012, .028), arm(.645, .03, .055), .015, .011), .015),
    (ell((.078, .925, -.062), (.088, .092, .072)), .03), (cone((.095, .90, 0), (.1, .52, .010), .088, .056), .04),
    (ell((.108, .74, .030), (.062, .17, .050)), .03), (ell((.095, .70, -.035), (.058, .16, .045)), .03),
    (ell((.1, .505, .016), (.052, .06, .052)), .02), (cone((.1, .48, .006), (.1, .10, -.008), .049, .034), .02),
    (ell((.1, .365, -.030), (.047, .105, .042)), .03),
    (cone((.1, .055, -.035), (.103, .048, .11), .044, .042), .03), (ell((.105, .038, .15), (.046, .036, .055)), .03),
]
f = np.full(X.shape, 9.)
for d, k in parts:
    f = join(f, d, k)
f = np.maximum(f, .002 - Y)  # flat soles
v, t, _, _ = marching_cubes(f, 0, spacing=(STEP,) * 3)
v += lo
a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
if np.einsum('ij,ij->i', np.cross(b - a, c - a), a - np.array([0, 1, 0])).mean() < 0: t = t[:, ::-1]
assert len(v) < 65536 and np.abs(v).max() < 2
b64 = lambda x: base64.b64encode(x.tobytes()).decode()
open('src/body.js', 'w').write('// Made by bake-body.py. Positions are in units of 2/32767 metres.\n'
    f"export const POS = '{b64(np.round(v / 2 * 32767).astype('<i2'))}';\nexport const TRI = '{b64(t.astype('<u2'))}';\n")
print(len(v), 'points', len(t), 'triangles')
