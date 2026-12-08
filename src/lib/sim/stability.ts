import type { VehicleConfig } from "./types";

/** Deck height drawn when the load height and overall height do not give one (same as the side view). */
const STANDARD_DECK = 1.2;

export interface Stability {
  /** Ground to the top of the deck. */
  deck: number;
  /** Ground to the centre of gravity. */
  cgHeight: number;
  /** True when no height was entered and the middle of the load is used. */
  cgAssumed: boolean;
  /** Across the outer edges of the trailer's wheels. */
  wheelWidth: number;
  /** True when no width was entered and the trailer's width is used. */
  wheelAssumed: boolean;
  /** The sideways tilt the team allows, in degrees. */
  safeAngle: number;
  /** The sideways tilt at which the vehicle tips, in degrees. */
  tipAngle: number;
  /** The safe angle is below the tipping angle. */
  ok: boolean;
}

/** Width of the trailer the load stands on. */
export function trailerWidth(c: VehicleConfig): number {
  return c.kind === "semi" ? c.semi.trailerWidth : Math.min(c.frontModule.width, c.rearModule.width);
}

/**
 * Sideways (lateral) tipping of the loaded trailer, seen from behind.
 * The vehicle is taken as one rigid body standing on its outer wheels, with its centre of gravity
 * on the centre line. It tips when the vertical line from the centre of gravity passes the outer
 * edge of the downhill wheels: tan(angle) = half the wheel width / centre of gravity height.
 * Suspension and tyre give, wind and movement are not included, so the real limit is lower.
 */
export function stability(c: VehicleConfig): Stability {
  const implied = c.overallHeight - c.load.height;
  const deck = implied >= 0.3 ? implied : STANDARD_DECK;
  const cgAssumed = c.stability.cgHeight === null;
  const cgHeight = c.stability.cgHeight ?? deck + c.load.height / 2;
  const wheelAssumed = c.stability.wheelWidth === null;
  const wheelWidth = c.stability.wheelWidth ?? trailerWidth(c);
  const tipAngle = (Math.atan2(wheelWidth / 2, cgHeight) * 180) / Math.PI;
  const safeAngle = c.stability.safeAngleDeg;
  return { deck, cgHeight, cgAssumed, wheelWidth, wheelAssumed, safeAngle, tipAngle, ok: safeAngle < tipAngle };
}
