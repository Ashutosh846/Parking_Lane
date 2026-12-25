import { fail, validBoundary, distanceToBoundary } from './domain.js';
import { findDistrictForPoint } from './vidarbha.js';

// District polygons come from the project's existing boundary dataset.
export function restrictionDistrict(boundary) {
    if (!validBoundary(boundary)) fail(422,'INVALID_GEOMETRY','Draw a valid restricted area');
    const vertices = boundary.coordinates.flatMap(([ring]) => ring.slice(0, -1));
    const district = findDistrictForPoint(vertices[0][1], vertices[0][0]);
    if (!district || vertices.some(([lng, lat]) => findDistrictForPoint(lat, lng)?.name !== district.name))
        fail(422,'OUTSIDE_DISTRICT','Draw the restricted area completely inside one Vidarbha district');
    return {district,vertices};
}

export function assertReportNearZone(point, boundary) {
    if (!point?.coordinates || distanceToBoundary(point.coordinates,boundary)>30)
        fail(422,'ZONE_LOCATION_MISMATCH','Draw the restricted zone within 30 m of the reported entrance');
}
