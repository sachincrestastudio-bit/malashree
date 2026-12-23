"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { getCurrentUser } from "@/actions/user";
import { getAssignedKitchenDetails, setAssignedKitchen } from "@/actions/kitchen";
import { useStore } from "@/lib/store";

function AuthSync() {
  const setProfile = useStore((s) => s.setProfile);

  useEffect(() => {
    const syncUserAndKitchen = async () => {
      const store = useStore.getState();

      // 1. If the user already resolved a branch locally (via GPS or LocationModal), sync that choice to cookie if needed instead of overwriting it.
      if (store.locationResolved && store.branchId) {
        setAssignedKitchen(store.branchId).catch(() => {});
      } else {
        const kitchenDetails = await getAssignedKitchenDetails();
        // Re-check store state in case Header GPS finished while awaiting server
        const latestState = useStore.getState();
        if (kitchenDetails && !latestState.locationResolved) {
          const branchIdentifier = kitchenDetails.code || kitchenDetails._id;
          latestState.resolveLocation(branchIdentifier);
          if (!latestState.userLocation?.kitchenName) {
            const coords = kitchenDetails.location?.coordinates;
            latestState.setUserLocation({
              lat: Array.isArray(coords) && coords.length >= 2 ? Number(coords[1]) : 18.5989,
              lng: Array.isArray(coords) && coords.length >= 2 ? Number(coords[0]) : 73.7978,
              label: kitchenDetails.area || "Pune",
              kitchenName: kitchenDetails.name,
              kitchenId: kitchenDetails._id?.toString(),
              branchCode: kitchenDetails.code,
              distanceKm: 1.0,
              etaMin: kitchenDetails.preparationTime || 22,
            });
          }
        }
      }

      // 2. Sync user profile
      const user = await getCurrentUser();
      if (user) {
        const latestState = useStore.getState();
        setProfile({
          name: user.name,
          phone: user.phone,
          address: user.address || "",
          googleAddress: user.googleAddress || "",
          exactAddress: user.exactAddress || "",
          branchId: latestState.branchId,
          email: user.email,
          role: user.role,
          joinedDate: user.joinedDate,
        });
      }
    };
    syncUserAndKitchen();
  }, [setProfile]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <AuthSync />
      {children}
    </QueryClientProvider>
  );
}
