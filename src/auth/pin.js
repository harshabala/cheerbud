import bcrypt from "bcrypt";

import { httpError } from "../httpError.js";

const BCRYPT_ROUNDS = 12;

export async function hashPin(pin, pepper) {
  if (!/^\d{4,6}$/.test(pin)) {
    throw httpError(400, "PIN must be 4-6 digits");
  }
  const peppered = `${pin}:${pepper}`;
  return bcrypt.hash(peppered, BCRYPT_ROUNDS);
}

export async function verifyPin(pin, hash, pepper) {
  if (!/^\d{4,6}$/.test(pin)) return false;
  const peppered = `${pin}:${pepper}`;
  return bcrypt.compare(peppered, hash);
}