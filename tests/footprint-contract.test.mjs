import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  orientedFootprintFromStats,
  classifyLoopsToComponents,
  analyzeOrientedFootprint,
} from '../app/roof-footprint-oriented.ts';

const SQFT_PER_M2 = 10.7639104167;
const METERS_PER_DEGREE = 111320;
const EARTH_RADIUS_METERS = 6371008.8;
const ORIGIN = { lat: 34, lng: -84 };

const bayberryStats = {
  address: "4920 Bayberry Drive, Cumming, GA 30040-9415, USA",
  totalGroundAreaSqFt: 1911.2475253752689,
  segments: [
    {
      index: 0,
      areaMeters2: 35.91052,
      areaSqFt: 386.5376202971137,
      groundAreaMeters2: 33.65,
      pitchDegrees: 20.437885,
      pitchRatio: "4.5/12",
      azimuthDegrees: 180.7467,
      center: {
        latitude: 34.2161194,
        longitude: -84.2149233,
      },
      boundingBox: {
        sw: {
          latitude: 34.2160909,
          longitude: -84.2149681,
        },
        ne: {
          latitude: 34.216144199999995,
          longitude: -84.2148797,
        },
      },
      planeHeightAtCenterMeters: 340.79156,
    },
    {
      index: 1,
      areaMeters2: 27.250582,
      areaSqFt: 293.3228234509375,
      groundAreaMeters2: 22.57,
      pitchDegrees: 34.08172,
      pitchRatio: "8/12",
      azimuthDegrees: 357.46378,
      center: {
        latitude: 34.2161636,
        longitude: -84.2148448,
      },
      boundingBox: {
        sw: {
          latitude: 34.216139,
          longitude: -84.21487429999999,
        },
        ne: {
          latitude: 34.216189899999996,
          longitude: -84.2148131,
        },
      },
      planeHeightAtCenterMeters: 341.41113,
    },
    {
      index: 2,
      areaMeters2: 18.941624,
      areaSqFt: 203.88594388281473,
      groundAreaMeters2: 15.83,
      pitchDegrees: 33.30853,
      pitchRatio: "8/12",
      azimuthDegrees: 171.70007,
      center: {
        latitude: 34.2161192,
        longitude: -84.21483649999999,
      },
      boundingBox: {
        sw: {
          latitude: 34.2160979,
          longitude: -84.21486480000002,
        },
        ne: {
          latitude: 34.2161419,
          longitude: -84.214793,
        },
      },
      planeHeightAtCenterMeters: 341.47754,
    },
    {
      index: 3,
      areaMeters2: 21.304293,
      areaSqFt: 229.3175013431289,
      groundAreaMeters2: 15.84,
      pitchDegrees: 41.968536,
      pitchRatio: "11/12",
      azimuthDegrees: 86.514084,
      center: {
        latitude: 34.216139399999996,
        longitude: -84.214812,
      },
      boundingBox: {
        sw: {
          latitude: 34.2161043,
          longitude: -84.2148321,
        },
        ne: {
          latitude: 34.216186199999996,
          longitude: -84.21479149999999,
        },
      },
      planeHeightAtCenterMeters: 340.7652,
    },
    {
      index: 4,
      areaMeters2: 19.845705,
      areaSqFt: 213.61739077625526,
      groundAreaMeters2: 13.61,
      pitchDegrees: 46.702175,
      pitchRatio: "12.5/12",
      azimuthDegrees: 270.33154,
      center: {
        latitude: 34.216166300000005,
        longitude: -84.21488810000001,
      },
      boundingBox: {
        sw: {
          latitude: 34.2161421,
          longitude: -84.2149068,
        },
        ne: {
          latitude: 34.2161906,
          longitude: -84.21487049999999,
        },
      },
      planeHeightAtCenterMeters: 340.9002,
    },
    {
      index: 5,
      areaMeters2: 15.672242,
      areaSqFt: 168.69460891684324,
      groundAreaMeters2: 12.76,
      pitchDegrees: 35.4938,
      pitchRatio: "8.5/12",
      azimuthDegrees: 355.86414,
      center: {
        latitude: 34.2161556,
        longitude: -84.214933,
      },
      boundingBox: {
        sw: {
          latitude: 34.2161427,
          longitude: -84.2149664,
        },
        ne: {
          latitude: 34.2161695,
          longitude: -84.2148984,
        },
      },
      planeHeightAtCenterMeters: 339.54285,
    },
    {
      index: 6,
      areaMeters2: 14.167805,
      areaSqFt: 152.50098382127433,
      groundAreaMeters2: 9.25,
      pitchDegrees: 49.240246,
      pitchRatio: "14/12",
      azimuthDegrees: 267.0495,
      center: {
        latitude: 34.216113799999995,
        longitude: -84.214879,
      },
      boundingBox: {
        sw: {
          latitude: 34.2160905,
          longitude: -84.2148922,
        },
        ne: {
          latitude: 34.2161425,
          longitude: -84.2148634,
        },
      },
      planeHeightAtCenterMeters: 341.55936,
    },
    {
      index: 7,
      areaMeters2: 11.019066,
      areaSqFt: 118.6082392997048,
      groundAreaMeters2: 8.26,
      pitchDegrees: 41.443405,
      pitchRatio: "10.5/12",
      azimuthDegrees: 90.059906,
      center: {
        latitude: 34.216105299999995,
        longitude: -84.2148587,
      },
      boundingBox: {
        sw: {
          latitude: 34.2160872,
          longitude: -84.2148706,
        },
        ne: {
          latitude: 34.216135699999995,
          longitude: -84.21483649999999,
        },
      },
      planeHeightAtCenterMeters: 341.62894,
    },
    {
      index: 8,
      areaMeters2: 8.188128,
      areaSqFt: 88.13627627247294,
      groundAreaMeters2: 5.92,
      pitchDegrees: 43.697445,
      pitchRatio: "11.5/12",
      azimuthDegrees: 187.75795,
      center: {
        latitude: 34.21607830000001,
        longitude: -84.2148639,
      },
      boundingBox: {
        sw: {
          latitude: 34.2160735,
          longitude: -84.214896,
        },
        ne: {
          latitude: 34.2160867,
          longitude: -84.2148273,
        },
      },
      planeHeightAtCenterMeters: 334.67795,
    },
    {
      index: 9,
      areaMeters2: 5.2607403,
      areaSqFt: 56.626137314723486,
      groundAreaMeters2: 5.18,
      pitchDegrees: 10.051174,
      pitchRatio: "2/12",
      azimuthDegrees: 350.55353,
      center: {
        latitude: 34.216084599999995,
        longitude: -84.21482139999999,
      },
      boundingBox: {
        sw: {
          latitude: 34.216075599999996,
          longitude: -84.2148385,
        },
        ne: {
          latitude: 34.216094399999996,
          longitude: -84.21480319999999,
        },
      },
      planeHeightAtCenterMeters: 335.14703,
    },
  ],
};

const belcrestStats = {
  address: "4625 Belcrest Way, Cumming, GA 30040-1407, USA",
  totalGroundAreaSqFt: 3292.8806312443994,
  segments: [
    {
      index: 0,
      areaMeters2: 28.320345,
      areaSqFt: 304.83765655003776,
      groundAreaMeters2: 21.230001,
      pitchDegrees: 41.44099,
      pitchRatio: "10.5/12",
      azimuthDegrees: 182.36746,
      center: {
        latitude: 34.2730488,
        longitude: -84.1153284,
      },
      boundingBox: {
        sw: {
          latitude: 34.2730339,
          longitude: -84.1153717,
        },
        ne: {
          latitude: 34.27306920000001,
          longitude: -84.11528919999999,
        },
      },
      planeHeightAtCenterMeters: 362.4334,
    },
    {
      index: 1,
      areaMeters2: 11.262922,
      areaSqFt: 121.23308343827959,
      groundAreaMeters2: 8.01,
      pitchDegrees: 44.668743,
      pitchRatio: "12/12",
      azimuthDegrees: 166.84778,
      center: {
        latitude: 34.2730439,
        longitude: -84.1152742,
      },
      boundingBox: {
        sw: {
          latitude: 34.273032799999996,
          longitude: -84.1152979,
        },
        ne: {
          latitude: 34.2730611,
          longitude: -84.1152427,
        },
      },
      planeHeightAtCenterMeters: 361.7378,
    },
    {
      index: 2,
      areaMeters2: 24.509407,
      areaSqFt: 263.8170613144399,
      groundAreaMeters2: 20.77,
      pitchDegrees: 32.06679,
      pitchRatio: "7.5/12",
      azimuthDegrees: 90.688644,
      center: {
        latitude: 34.2730643,
        longitude: -84.11525940000001,
      },
      boundingBox: {
        sw: {
          latitude: 34.2730388,
          longitude: -84.1152977,
        },
        ne: {
          latitude: 34.2730837,
          longitude: -84.115229,
        },
      },
      planeHeightAtCenterMeters: 362.1886,
    },
    {
      index: 3,
      areaMeters2: 21.58429,
      areaSqFt: 232.33136396807365,
      groundAreaMeters2: 19.460001,
      pitchDegrees: 25.633247,
      pitchRatio: "6/12",
      azimuthDegrees: 292.7345,
      center: {
        latitude: 34.2730785,
        longitude: -84.1153252,
      },
      boundingBox: {
        sw: {
          latitude: 34.2730584,
          longitude: -84.1153709,
        },
        ne: {
          latitude: 34.2731097,
          longitude: -84.1152954,
        },
      },
      planeHeightAtCenterMeters: 363.56247,
    },
    {
      index: 4,
      areaMeters2: 15.939873,
      areaSqFt: 171.57536502557508,
      groundAreaMeters2: 12.27,
      pitchDegrees: 39.66696,
      pitchRatio: "10/12",
      azimuthDegrees: 189.06985,
      center: {
        latitude: 34.2730934,
        longitude: -84.1153442,
      },
      boundingBox: {
        sw: {
          latitude: 34.273061399999996,
          longitude: -84.1153729,
        },
        ne: {
          latitude: 34.2731098,
          longitude: -84.11530619999999,
        },
      },
      planeHeightAtCenterMeters: 363.22125,
    },
    {
      index: 5,
      areaMeters2: 70.69644,
      areaSqFt: 760.9701469396065,
      groundAreaMeters2: 60.49,
      pitchDegrees: 31.170595,
      pitchRatio: "7.5/12",
      azimuthDegrees: 91.67129,
      center: {
        latitude: 34.273127599999995,
        longitude: -84.1152659,
      },
      boundingBox: {
        sw: {
          latitude: 34.2730794,
          longitude: -84.11530169999999,
        },
        ne: {
          latitude: 34.273196399999996,
          longitude: -84.11522509999999,
        },
      },
      planeHeightAtCenterMeters: 363.00113,
    },
    {
      index: 6,
      areaMeters2: 11.057884,
      areaSqFt: 119.02607277426026,
      groundAreaMeters2: 9.18,
      pitchDegrees: 33.883087,
      pitchRatio: "8/12",
      azimuthDegrees: 348.21146,
      center: {
        latitude: 34.2731194,
        longitude: -84.1153401,
      },
      boundingBox: {
        sw: {
          latitude: 34.2731083,
          longitude: -84.1153605,
        },
        ne: {
          latitude: 34.27313650000001,
          longitude: -84.11530859999999,
        },
      },
      planeHeightAtCenterMeters: 363.6056,
    },
    {
      index: 7,
      areaMeters2: 40.448917,
      areaSqFt: 435.3885190405337,
      groundAreaMeters2: 34.9,
      pitchDegrees: 30.365671,
      pitchRatio: "7/12",
      azimuthDegrees: 265.50262,
      center: {
        latitude: 34.2731516,
        longitude: -84.11532810000001,
      },
      boundingBox: {
        sw: {
          latitude: 34.2731081,
          longitude: -84.1153637,
        },
        ne: {
          latitude: 34.2731979,
          longitude: -84.1152956,
        },
      },
      planeHeightAtCenterMeters: 363.41092,
    },
    {
      index: 8,
      areaMeters2: 21.042938,
      areaSqFt: 226.50429953617225,
      groundAreaMeters2: 14.410001,
      pitchDegrees: 46.78088,
      pitchRatio: "13/12",
      azimuthDegrees: 188.40788,
      center: {
        latitude: 34.2731473,
        longitude: -84.1153771,
      },
      boundingBox: {
        sw: {
          latitude: 34.2731272,
          longitude: -84.11539789999999,
        },
        ne: {
          latitude: 34.2731644,
          longitude: -84.1153456,
        },
      },
      planeHeightAtCenterMeters: 361.3598,
    },
    {
      index: 9,
      areaMeters2: 16.740332,
      areaSqFt: 180.19143399381633,
      groundAreaMeters2: 13.1,
      pitchDegrees: 38.506157,
      pitchRatio: "9.5/12",
      azimuthDegrees: 97.10962,
      center: {
        latitude: 34.273156799999995,
        longitude: -84.11524539999999,
      },
      boundingBox: {
        sw: {
          latitude: 34.2731406,
          longitude: -84.1152671,
        },
        ne: {
          latitude: 34.2731776,
          longitude: -84.1152257,
        },
      },
      planeHeightAtCenterMeters: 362.0779,
    },
    {
      index: 10,
      areaMeters2: 14.793562,
      areaSqFt: 159.23657611189728,
      groundAreaMeters2: 9.2300005,
      pitchDegrees: 51.397034,
      pitchRatio: "15/12",
      azimuthDegrees: 357.2029,
      center: {
        latitude: 34.273176899999996,
        longitude: -84.1153685,
      },
      boundingBox: {
        sw: {
          latitude: 34.2731614,
          longitude: -84.1153945,
        },
        ne: {
          latitude: 34.2731986,
          longitude: -84.1153412,
        },
      },
      planeHeightAtCenterMeters: 361.64542,
    },
    {
      index: 11,
      areaMeters2: 29.521711,
      areaSqFt: 317.769052551707,
      groundAreaMeters2: 15.77,
      pitchDegrees: 57.71147,
      pitchRatio: "19/12",
      azimuthDegrees: 356.97412,
      center: {
        latitude: 34.2731861,
        longitude: -84.115302,
      },
      boundingBox: {
        sw: {
          latitude: 34.2731656,
          longitude: -84.11534759999999,
        },
        ne: {
          latitude: 34.2731993,
          longitude: -84.11525429999999,
        },
      },
      planeHeightAtCenterMeters: 362.72906,
    },
  ],
};

function metersToLatLng(x, y, origin = ORIGIN) {
  const metersPerLng = METERS_PER_DEGREE * Math.cos(origin.lat * Math.PI / 180);
  return {
    lat: origin.lat + y / METERS_PER_DEGREE,
    lng: origin.lng + x / metersPerLng,
  };
}

function metersToSolarPoint(x, y, origin = ORIGIN) {
  const point = metersToLatLng(x, y, origin);
  return { latitude: point.lat, longitude: point.lng };
}

function ringFromMeters(points, origin = ORIGIN) {
  return points.map(([x, y]) => metersToLatLng(x, y, origin));
}

function square(cx, cy, half) {
  return [
    [cx - half, cy - half],
    [cx + half, cy - half],
    [cx + half, cy + half],
    [cx - half, cy + half],
  ];
}

function segmentFromRect({ cx, cy, width, height, azimuthDegrees, pitchDegrees, origin = ORIGIN }) {
  const sw = metersToSolarPoint(cx - width / 2, cy - height / 2, origin);
  const ne = metersToSolarPoint(cx + width / 2, cy + height / 2, origin);
  const center = metersToSolarPoint(cx, cy, origin);
  const groundAreaMeters2 = width * height;
  const areaMeters2 = groundAreaMeters2 / Math.cos(pitchDegrees * Math.PI / 180);
  return {
    boundingBox: { sw, ne },
    center,
    azimuthDegrees,
    pitchDegrees,
    areaMeters2,
    groundAreaMeters2,
    areaSqFt: areaMeters2 * SQFT_PER_M2,
  };
}

function sphericalAreaSqFt(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  let sum = 0;
  for (let index = 0; index < ring.length; index++) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    const phi1 = a.lat * Math.PI / 180;
    const phi2 = b.lat * Math.PI / 180;
    let deltaLng = (b.lng - a.lng) * Math.PI / 180;
    if (deltaLng > Math.PI) deltaLng -= 2 * Math.PI;
    if (deltaLng < -Math.PI) deltaLng += 2 * Math.PI;
    sum += deltaLng * (Math.sin(phi1) + Math.sin(phi2));
  }
  const areaM2 = Math.abs(sum) * EARTH_RADIUS_METERS * EARTH_RADIUS_METERS / 2;
  return areaM2 * SQFT_PER_M2;
}

function assertOpenRing(ring, label) {
  assert.ok(Array.isArray(ring), `${label}: ring must be an array`);
  assert.ok(ring.length >= 3, `${label}: ring must have at least 3 points`);
  for (const point of ring) {
    assert.ok(
      point && typeof point.lat === 'number' && typeof point.lng === 'number',
      `${label}: every point must be a {lat,lng} object`,
    );
  }
  const distinct = new Set(ring.map(point => `${point.lat},${point.lng}`));
  assert.ok(distinct.size >= 3, `${label}: ring must have at least 3 distinct points`);
  const first = ring[0];
  const last = ring[ring.length - 1];
  assert.ok(
    !(Math.abs(first.lat - last.lat) < 1e-9 && Math.abs(first.lng - last.lng) < 1e-9),
    `${label}: ring must be open`,
  );
}

function assertClose(actual, expected, tolerance, message) {
  const difference = Math.abs(actual - expected);
  assert.ok(
    difference <= tolerance,
    `${message}: actual=${actual}, expected=${expected}, difference=${difference}, tolerance=${tolerance}`,
  );
}

function assertDiagnosticsShape(diagnostics) {
  assert.equal(typeof diagnostics.segments, 'number');
  assert.equal(typeof diagnostics.reconstructed, 'number');
  assert.equal(typeof diagnostics.fellBack, 'number');
  assert.ok(diagnostics.methods && typeof diagnostics.methods === 'object');
  assert.ok(diagnostics.failures && typeof diagnostics.failures === 'object');
  assert.equal(typeof diagnostics.sumGroundSqFt, 'number');
  assert.equal(typeof diagnostics.aabbUnionSqFt, 'number');
  assert.equal(typeof diagnostics.outlineSqFt, 'number');
  assert.equal(typeof diagnostics.keptTotalSqFt, 'number');
  assert.ok(Array.isArray(diagnostics.componentsSqFt));
  assert.ok('discarded' in diagnostics);
  assert.ok('computedOutline' in diagnostics);
}

test('fixture parity: oriented path rejects Bayberry and Belcrest with expected diagnostics', () => {
  assert.equal(orientedFootprintFromStats(bayberryStats.segments), null);
  const bayberry = analyzeOrientedFootprint(bayberryStats.segments);
  assert.equal(bayberry.footprint, null);
  assertDiagnosticsShape(bayberry.diagnostics);
  assert.equal(bayberry.diagnostics.segments, 10);
  assertClose(
    bayberry.diagnostics.keptTotalSqFt,
    2112.6078635542135,
    1e-6,
    'Bayberry kept total sq ft',
  );
  assertClose(
    bayberry.diagnostics.sumGroundSqFt,
    1537.839881233929,
    1e-6,
    'Bayberry summed Solar ground sq ft',
  );
  assert.equal(
    bayberry.diagnostics.discarded,
    'A2: wrap outside ±12% of the summed Solar ground area',
  );

  assert.equal(orientedFootprintFromStats(belcrestStats.segments), null);
  const belcrest = analyzeOrientedFootprint(belcrestStats.segments);
  assert.equal(belcrest.footprint, null);
  assertDiagnosticsShape(belcrest.diagnostics);
  assert.equal(belcrest.diagnostics.segments, 12);
  assert.equal(belcrest.diagnostics.reconstructed, 0);
  assert.equal(belcrest.diagnostics.discarded, 'no segment reconstructed');
});

test('accepted synthetic two-plane gable returns an oriented open-ring footprint', () => {
  const segments = [
    segmentFromRect({
      cx: 0,
      cy: -2.5,
      width: 10,
      height: 5,
      azimuthDegrees: 180,
      pitchDegrees: 30,
    }),
    segmentFromRect({
      cx: 0,
      cy: 2.5,
      width: 10,
      height: 5,
      azimuthDegrees: 0,
      pitchDegrees: 30,
    }),
  ];

  const wrapper = orientedFootprintFromStats(segments);
  assert.ok(wrapper, 'expected orientedFootprintFromStats to accept the synthetic gable');
  assert.equal(wrapper.source, 'oriented');

  const { footprint, diagnostics } = analyzeOrientedFootprint(segments);
  assert.ok(footprint, 'expected analyzeOrientedFootprint to accept the synthetic gable');
  assert.equal(footprint.source, 'oriented');
  assert.equal(diagnostics.discarded, null);
  assert.equal(diagnostics.reconstructed, 2);
  assert.ok(footprint.components.length >= 1, 'expected at least one footprint component');

  for (let componentIndex = 0; componentIndex < footprint.components.length; componentIndex++) {
    const component = footprint.components[componentIndex];
    assertOpenRing(component.outer, `accepted component ${componentIndex} outer`);
    assert.ok(
      Array.isArray(component.holes),
      `accepted component ${componentIndex} holes must be an array`,
    );
    for (let holeIndex = 0; holeIndex < component.holes.length; holeIndex++) {
      assertOpenRing(
        component.holes[holeIndex],
        `accepted component ${componentIndex} hole ${holeIndex}`,
      );
    }
  }
});

test('classifyLoopsToComponents nests a hole and promotes an island inside the hole', () => {
  const outer = ringFromMeters(square(0, 0, 30));
  const hole = ringFromMeters(square(0, 0, 10));
  const island = ringFromMeters(square(0, 0, 4));

  const withHole = classifyLoopsToComponents([outer, hole]);
  assert.ok(withHole);
  assert.equal(withHole.components.length, 1);
  assert.equal(withHole.components[0].holes.length, 1);
  assertOpenRing(withHole.components[0].outer, 'withHole outer');
  assertOpenRing(withHole.components[0].holes[0], 'withHole hole');

  const withIsland = classifyLoopsToComponents([outer, hole, island]);
  assert.ok(withIsland);
  assert.equal(withIsland.components.length, 2);
  assert.equal(withIsland.components[0].holes.length, 1);
  assert.equal(withIsland.components[1].holes.length, 0);
  assert.ok(
    sphericalAreaSqFt(withIsland.components[0].outer) > sphericalAreaSqFt(withIsland.components[1].outer),
    'outer component should be larger than the detached island component',
  );
});

test('classifyLoopsToComponents keeps disjoint and single-vertex-touching loops as siblings', () => {
  const left = ringFromMeters(square(-40, 0, 10));
  const right = ringFromMeters(square(40, 0, 10));
  const disjoint = classifyLoopsToComponents([left, right]);
  assert.ok(disjoint);
  assert.equal(disjoint.components.length, 2);
  for (const component of disjoint.components) {
    assert.equal(component.holes.length, 0);
  }

  const a = ringFromMeters([[0, 0], [20, 0], [20, 20], [0, 20]]);
  const b = ringFromMeters([[20, 20], [40, 20], [40, 40], [20, 40]]);
  const touching = classifyLoopsToComponents([a, b]);
  assert.ok(touching);
  assert.equal(touching.components.length, 2);
  for (const component of touching.components) {
    assert.equal(component.holes.length, 0);
  }
});

test('classifyLoopsToComponents rejects equal-area crossing loops as invalid topology', () => {
  const axisAligned = ringFromMeters(square(0, 0, 10));
  const diagonal = 10 * Math.SQRT2;
  const diamond = ringFromMeters([
    [0, -diagonal],
    [diagonal, 0],
    [0, diagonal],
    [-diagonal, 0],
  ]);

  assert.equal(classifyLoopsToComponents([axisAligned, diamond]), null);
});

test('classifyLoopsToComponents net area equals outer areas minus hole areas', () => {
  const outer = ringFromMeters(square(0, 0, 30));
  const hole = ringFromMeters(square(0, 0, 10));
  const island = ringFromMeters(square(0, 0, 4));

  const result = classifyLoopsToComponents([outer, hole, island]);
  assert.ok(result);

  const expected = result.components.reduce((sum, component) => {
    let area = sphericalAreaSqFt(component.outer);
    for (const componentHole of component.holes) {
      area -= sphericalAreaSqFt(componentHole);
    }
    return sum + area;
  }, 0);

  assertClose(
    result.netAreaSqFt,
    expected,
    Math.max(0.5, Math.abs(expected) * 0.001),
    'classified net area',
  );
});
