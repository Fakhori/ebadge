// One driver per badge family. A driver has: id, label, filters, services, and
// open(gattServer) -> { info, upload(bytes, onProgress), abort(error) }.
// upload() takes a JPEG picture or a Motion JPEG AVI animation.
import { bg02 } from './bg02.js';

export const drivers = [bg02];

export const requestOptions = () => ({
  filters: drivers.flatMap((d) => d.filters),
  optionalServices: [...new Set(drivers.flatMap((d) => d.services))],
});

export const driverFor = (name = '') =>
  drivers.find((d) => d.filters.some((f) => name.startsWith(f.namePrefix)));
