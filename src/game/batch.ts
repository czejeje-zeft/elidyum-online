import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Bake only rigid siblings into their parent's local frame. Every joint,
// station pivot and moving surface keeps its original scene transform.
export function batchRigidParts(root: THREE.Object3D, dynamic: THREE.Object3D[]) {
  const excluded = new Set(dynamic);
  function bake(parent: THREE.Object3D) {
    const buckets = new Map<string, THREE.Mesh[]>();
    for (const child of parent.children) {
      if (child.children.length) bake(child);
      if (!(child instanceof THREE.Mesh) || child.children.length || excluded.has(child)
        || !child.visible || Array.isArray(child.material) || child.material.transparent
        || child.scale.x * child.scale.y * child.scale.z <= 0) continue;
      const geo = child.geometry;
      const key = [child.material.uuid, child.castShadow, child.receiveShadow,
        child.renderOrder, !!geo.index, ...Object.keys(geo.attributes).sort()].join('/');
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(child);
    }
    for (const parts of buckets.values()) {
      if (parts.length < 2) continue;
      const pieces = parts.map(m => {
        m.updateMatrix();
        return m.geometry.clone().applyMatrix4(m.matrix);
      });
      const combined = mergeGeometries(pieces);
      pieces.forEach(p => p.dispose());
      if (!combined) continue;
      const first = parts[0];
      const mesh = new THREE.Mesh(combined, first.material);
      mesh.castShadow = first.castShadow;
      mesh.receiveShadow = first.receiveShadow;
      mesh.renderOrder = first.renderOrder;
      parent.remove(...parts);
      parent.add(mesh);
    }
  }
  bake(root);
}
