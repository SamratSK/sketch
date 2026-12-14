// Classes written in Sketch itself and compiled together with the program that
// uses them.

export const LIBRARY: Record<string, string> = {
  PVector: `
class PVector {
  float x, y, z;
  PVector() {}
  PVector(float x, float y) { this.x = x; this.y = y; }
  PVector(float x, float y, float z) { this.x = x; this.y = y; this.z = z; }
  PVector copy() { return new PVector(x, y, z); }
  PVector set(float nx, float ny) { x = nx; y = ny; return this; }
  PVector add(PVector v) { x += v.x; y += v.y; z += v.z; return this; }
  PVector add(float dx, float dy) { x += dx; y += dy; return this; }
  PVector sub(PVector v) { x -= v.x; y -= v.y; z -= v.z; return this; }
  PVector sub(float dx, float dy) { x -= dx; y -= dy; return this; }
  PVector mult(float k) { x *= k; y *= k; z *= k; return this; }
  PVector div(float k) { x /= k; y /= k; z /= k; return this; }
  float magSq() { return x * x + y * y + z * z; }
  float mag() { return sqrt(magSq()); }
  PVector normalize() { float m = mag(); if (m != 0) div(m); return this; }
  PVector setMag(float length) { normalize(); return mult(length); }
  PVector limit(float most) { if (magSq() > most * most) setMag(most); return this; }
  float heading() { return atan2(y, x); }
  PVector rotate(float angle) {
    float old = x;
    x = old * cos(angle) - y * sin(angle);
    y = old * sin(angle) + y * cos(angle);
    return this;
  }
  float dot(PVector v) { return x * v.x + y * v.y + z * v.z; }
  PVector cross(PVector v) {
    return new PVector(y * v.z - v.y * z, z * v.x - v.z * x, x * v.y - v.x * y);
  }
  float dist(PVector v) { float dx = x - v.x, dy = y - v.y, dz = z - v.z; return sqrt(dx * dx + dy * dy + dz * dz); }
  PVector lerp(PVector v, float t) { x += (v.x - x) * t; y += (v.y - y) * t; z += (v.z - z) * t; return this; }
  static PVector add(PVector a, PVector b) { return a.copy().add(b); }
  static PVector sub(PVector a, PVector b) { return a.copy().sub(b); }
  static PVector mult(PVector a, float k) { return a.copy().mult(k); }
  static PVector div(PVector a, float k) { return a.copy().div(k); }
  static float dist(PVector a, PVector b) { return a.dist(b); }
  static float dot(PVector a, PVector b) { return a.dot(b); }
  static PVector fromAngle(float angle) { return new PVector(cos(angle), sin(angle)); }
  static PVector random2D() { return PVector.fromAngle(random(TWO_PI)); }
  static float angleBetween(PVector a, PVector b) {
    float lengths = a.mag() * b.mag();
    if (lengths == 0) return 0;
    return acos(constrain(a.dot(b) / lengths, -1.0, 1.0));
  }
}
`,
};
