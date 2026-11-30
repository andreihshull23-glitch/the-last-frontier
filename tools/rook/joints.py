# Rook's joints in the mesh's own pose (glTF axes, metres, mesh scaled to 1.812 tall), read off front/side renders.
J = {
 'Body': (0.02, 0.86, 0.0), 'Hips': (0.02, 0.89, 0.02), 'Abdomen': (0.02, 0.99, 0.01), 'Torso': (0.02, 1.15, 0.0),
 'Chest': (0.02, 1.37, -0.01), 'Neck': (0.02, 1.53, 0.0), 'Head': (0.02, 1.60, 0.02), 'HeadTop': (0.02, 1.81, 0.02),
 'Shoulder.L': (0.12, 1.45, -0.01), 'UpperArm.L': (0.23, 1.46, -0.02), 'LowerArm.L': (0.27, 1.13, -0.04), 'Wrist.L': (0.30, 0.95, 0.0), 'Tip.L': (0.31, 0.82, 0.01),
 'Shoulder.R': (-0.08, 1.45, -0.01), 'UpperArm.R': (-0.19, 1.46, -0.02), 'LowerArm.R': (-0.255, 1.13, -0.04), 'Wrist.R': (-0.27, 0.95, 0.0), 'Tip.R': (-0.28, 0.82, 0.01),
 'UpperLeg.L': (0.12, 0.93, 0.01), 'LowerLeg.L': (0.18, 0.49, 0.04), 'Foot.L': (0.22, 0.11, -0.05), 'Toe.L': (0.23, 0.03, 0.16),
 'UpperLeg.R': (-0.08, 0.93, 0.01), 'LowerLeg.R': (-0.14, 0.49, 0.04), 'Foot.R': (-0.18, 0.11, -0.05), 'Toe.R': (-0.19, 0.03, 0.16),
 'Pelvis': (0.02, 0.78, 0.02),
}
# deform bone -> (head joint, tail joint)
SEG = {
 'Hips': ('Pelvis', 'Abdomen'), 'Abdomen': ('Abdomen', 'Torso'), 'Torso': ('Torso', 'Chest'), 'Chest': ('Chest', 'Neck'),
 'Neck': ('Neck', 'Head'), 'Head': ('Head', 'HeadTop'),
}
for s in 'LR':
    SEG.update({f'Shoulder.{s}': (f'Shoulder.{s}', f'UpperArm.{s}'), f'UpperArm.{s}': (f'UpperArm.{s}', f'LowerArm.{s}'),
                f'LowerArm.{s}': (f'LowerArm.{s}', f'Wrist.{s}'), f'Wrist.{s}': (f'Wrist.{s}', f'Tip.{s}'),
                f'UpperLeg.{s}': (f'UpperLeg.{s}', f'LowerLeg.{s}'), f'LowerLeg.{s}': (f'LowerLeg.{s}', f'Foot.{s}'), f'Foot.{s}': (f'Foot.{s}', f'Toe.{s}')})
