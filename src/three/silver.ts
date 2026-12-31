import { Color, type Material, type MeshPhysicalMaterial } from 'three';

/**
 * The one colour of every can's bare metal: the wall under the label, the
 * shoulder, the foot, the rim and the lid, on the shelf, in the hand and in
 * the pictures of the collection alike. A plain aluminium grey with no lean
 * to blue or to brown; whatever tint a can shows comes from the light it
 * stands in. The source models gave each part a blue-grey of its own, and the
 * empty cans had been given a warm one.
 */
export const SILVER = new Color(0.62, 0.625, 0.63);
/** The scored line round the lid: the same metal, in its own shadow. */
const SCORE = new Color(0.14, 0.142, 0.145);

/** The materials of a can that are bare metal, by the names the models give them. */
const BARE = /^Can_(Aluminium|Roll|Lid|Foot|Neck|Film)$/;

export const isBareMetal = (material: Material) => BARE.test(material.name);

/** Gives a material of a can the shared silver, if it is one of the bare metal parts. Returns true if it was. */
export function makeSilver(material: MeshPhysicalMaterial) {
  if (material.name === 'Can_Score') {
    material.color.copy(SCORE);
    return false;
  }
  if (!isBareMetal(material)) return false;
  material.color.copy(SILVER);
  return true;
}

/**
 * How much of its colour a reflection in the bare metal loses, 0 to 1. The
 * night sky, the orange cabinet and the amber lamp at the side all mirror in
 * a can; left as they are they paint it blue in one place and brown in
 * another. Their brightness stays, so the can still shows where it stands.
 */
export const PALE = 0.82;
