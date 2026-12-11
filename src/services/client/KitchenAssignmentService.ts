
import { calculateHaversineDistance } from '../../utils/client/locationUtils';
import { BRANCHES } from '../../lib/data';

const KITCHENS_COORDS: Record<string, { lat: number; lng: number; radiusKm: number }> = {
  "pimple-saudagar": { lat: 18.5989276, lng: 73.7978578, radiusKm: 10 },
  "sangvi": { lat: 18.5814833, lng: 73.8174781, radiusKm: 10 },
  "pimpri": { lat: 18.6163301, lng: 73.8008911, radiusKm: 10 },
  "chinchwad-station": { lat: 18.6275, lng: 73.7997, radiusKm: 10 },
  "chinchwad-gaon": { lat: 18.6350, lng: 73.7850, radiusKm: 10 },
  "kalewadi": { lat: 18.6171116, lng: 73.7842948, radiusKm: 10 },
};

export interface KitchenAssignmentResult {
  kitchenId: string | null;
  distance: number | null;
  isOutsideDeliveryArea: boolean;
}

export const assignNearestKitchen = (lat: number, lng: number): KitchenAssignmentResult => {
  let nearestBranchId: string | null = null;
  let minDistance = Infinity;

  BRANCHES.forEach((b) => {
    const coords = KITCHENS_COORDS[b.id];
    if (coords) {
      const dist = calculateHaversineDistance(lat, lng, coords.lat, coords.lng);
      if (dist < minDistance) {
        minDistance = dist;
        nearestBranchId = b.id;
      }
    }
  });

  if (nearestBranchId) {
    const coords = KITCHENS_COORDS[nearestBranchId];
    if (minDistance > coords.radiusKm) {
      return { kitchenId: null, distance: minDistance, isOutsideDeliveryArea: true };
    }
  }

  return { 
    kitchenId: nearestBranchId, 
    distance: minDistance === Infinity ? null : minDistance, 
    isOutsideDeliveryArea: false 
  };
};
