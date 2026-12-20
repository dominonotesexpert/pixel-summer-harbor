export interface FloatOptions {
  radius: number;
  tilt: number;
  ease: number;
}
export class Floater {
  private readonly heightAt: (x: number, z: number, t: number) => number;
  private readonly options: FloatOptions;
  constructor(heightAt: (x: number, z: number, t: number) => number, options: FloatOptions) {
    this.heightAt = heightAt;
    this.options = options;
  }
  y = 0;
  pitch = 0;
  roll = 0;
  update(x: number, z: number, yaw: number, t: number) {
    const { radius: r, tilt, ease } = this.options;
    const sn = Math.sin(yaw) * r,
      c = Math.cos(yaw) * r;
    const h = (dx: number, dz: number) => this.heightAt(x + dx, z + dz, t);
    const rear = h(sn, c),
      bow = h(-sn, -c),
      right = h(c, -sn),
      left = h(-c, sn);
    this.y += ((rear + bow + right + left) / 4 - this.y) * ease;
    this.pitch += (Math.atan2(bow - rear, 2 * r) * tilt - this.pitch) * ease;
    this.roll += (Math.atan2(right - left, 2 * r) * tilt - this.roll) * ease;
  }
}

