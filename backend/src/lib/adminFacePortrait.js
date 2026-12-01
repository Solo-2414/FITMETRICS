export const ID_GHOST_FACE_AREA_RATIO = 2.5;

const rectangleArea = (face) => {
  const width = Number(face?.face_rectangle?.width);
  const height = Number(face?.face_rectangle?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 0;
  return width * height;
};

export function evaluateIdPortraitFaces(faces) {
  const receivedFaces = Array.isArray(faces) ? faces : [];
  const idFaceCount = receivedFaces.length;
  if (idFaceCount === 0) {
    return { accepted: false, noPortraitFaceFound: true, idFaceCount };
  }
  if (idFaceCount === 1) {
    return { accepted: true, noPortraitFaceFound: false, idFaceCount };
  }
  const areas = receivedFaces.map(rectangleArea).sort((left, right) => right - left);
  return {
    accepted: areas[1] > 0 && areas[0] >= areas[1] * ID_GHOST_FACE_AREA_RATIO,
    noPortraitFaceFound: false,
    idFaceCount,
  };
}
