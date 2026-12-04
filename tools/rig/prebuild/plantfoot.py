# plantfoot.py rig.json out.json side ankleY: a source model caught mid-step with one heel up (the walker): turn that
# foot flat about the ankle like the other foot, then swing the shin about the knee (in the leg's y-z plane) until
# the ankle is at ankleY. Linear blend skinning with the rig's own weights, so the knee and ankle bend smoothly.
import json, sys, numpy as np
R = json.load(open(sys.argv[1])); s = sys.argv[3]; o = 'L' if s == 'R' else 'R'; ankleY = float(sys.argv[4])
J = {k: np.array(v, float) for k, v in R['joints'].items()}
def rx(a):
    c, si = np.cos(a), np.sin(a); return np.array([[1, 0, 0], [0, c, -si], [0, si, c]])
pitch = lambda v: np.arctan2(v[1], np.hypot(v[0], v[2]))   # up-angle of a vector
# 1. the foot: its ankle->toe pitch made equal to the other foot's
fwd = np.sign((J['Toe.' + s] - J['Foot.' + s])[2]) or 1
d_self = J['Toe.' + s] - J['Foot.' + s]; d_oth = J['Toe.' + o] - J['Foot.' + o]
a_foot = (pitch(d_oth) - pitch(d_self)) * fwd    # rotation about +x raises a +z-pointing vector
Rf = rx(a_foot)
# 2. the shin: about the knee so the ankle lands at ankleY (keeping its distance)
k = J['LowerLeg.' + s]; v = J['Foot.' + s] - k
L = np.hypot(v[1], v[2]); ty = ankleY - k[1]; tz = np.sign(v[2]) * np.sqrt(max(L * L - ty * ty, 0))
a_knee = np.arctan2(ty, tz) - np.arctan2(v[1], v[2])
a_knee = np.arctan2(np.sin(a_knee), np.cos(a_knee))
Rk = np.array([[1, 0, 0], [0, np.cos(a_knee), -np.sin(a_knee)], [0, np.sin(a_knee), np.cos(a_knee)]])
# rotation in (y, z): the matrix above acting on (x, y, z) rotates y->z by a_knee, which is the angle in the (z,y)
# convention atan2(y, z) only with a sign flip; check below and flip if needed
if abs((k + Rk @ v)[1] - ankleY) > 1e-3: Rk = Rk.T
print('foot turn', round(np.degrees(a_foot), 1), 'knee turn', round(np.degrees(a_knee), 1), 'ankle ->', np.round(k + Rk @ v, 3))
ank = J['Foot.' + s]
dk = Rk @ d_self
for sg in (1, -1):
    Rf = rx(sg * abs(pitch(d_oth) - pitch(dk)))
    if abs(pitch(Rk @ Rf @ d_self) - pitch(d_oth)) < 1e-3: break
print('foot turn (final)', round(np.degrees(sg * abs(pitch(d_oth) - pitch(dk))), 1))
def T_knee(p): return k + (p - k) @ Rk.T
def T_foot(p): return T_knee(ank + (p - ank) @ Rf.T)
for vv in R['verts']:
    w = dict(vv['w']); wk = w.get('LowerLeg.' + s, 0); wf = w.get('Foot.' + s, 0)
    if wk + wf == 0: continue
    p = np.array(vv['p']); n = np.array(vv['n'])
    q = p * (1 - wk - wf) + T_knee(p) * wk + T_foot(p) * wf
    nn = n * (1 - wk - wf) + (n @ Rk.T) * wk + (n @ Rf.T @ Rk.T) * wf
    vv['p'] = [round(float(x), 5) for x in q]; vv['n'] = [round(float(x), 4) for x in nn / max(np.linalg.norm(nn), 1e-9)]
R['joints']['Toe.' + s] = [round(float(x), 5) for x in T_foot(J['Toe.' + s])]
R['joints']['Foot.' + s] = [round(float(x), 5) for x in T_knee(ank)]
json.dump(R, open(sys.argv[2], 'w'))
p = np.array([v['p'] for v in R['verts']]); print('lowest', p[:, 1].min().round(3), 'joints', R['joints']['Foot.' + s], R['joints']['Toe.' + s])
