
"use client";

import { useState, useEffect } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { resolveUserSession } from '@/lib/auth/resolve-session';

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [shopName, setShopName] = useState<string | null>(null);
  const [userStatus, setUserStatus] = useState<string>('active');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const storedRole = typeof window !== "undefined" ? localStorage.getItem("userRole") : null;
    const storedShopName = typeof window !== "undefined" ? localStorage.getItem("shopName") : null;
    const storedStatus = typeof window !== "undefined" ? localStorage.getItem("userStatus") : null;
    if (storedRole) {
        setUserRole(storedRole);
    }
    if (storedShopName) {
        setShopName(storedShopName);
    }
    if (storedStatus) {
        setUserStatus(storedStatus);
    }
    
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setLoading(true);
      if (currentUser) {
        setUser(currentUser);
        // Always re-verify the role on auth state change for security.
        try {
          const resolved = await resolveUserSession(currentUser, {
            role: storedRole,
            shopName: storedShopName,
            status: storedStatus,
          });
          const finalRole = resolved.userRole;
          const fetchedShopName = resolved.shopName;
          const fetchedStatus = resolved.userStatus;
          
          setUserRole(finalRole);
          setShopName(fetchedShopName);
          setUserStatus(fetchedStatus);
          
          if (typeof window !== "undefined") {
            if (finalRole) {
              localStorage.setItem("userRole", finalRole);
            } else {
              localStorage.removeItem("userRole");
            }
            if (fetchedShopName) {
              localStorage.setItem("shopName", fetchedShopName);
            } else {
              localStorage.removeItem("shopName");
            }
            if (fetchedStatus) {
              localStorage.setItem("userStatus", fetchedStatus);
            } else {
              localStorage.removeItem("userStatus");
            }
          }
        } catch (error) {
          console.error("Error fetching user role:", error);
          // Preserve cached user role so user is not logged out during temporary network drop
          const fallbackRole = storedRole || 'Staff';
          const fallbackShop = storedShopName || currentUser.displayName || currentUser.email?.split("@")[0] || 'User';
          const fallbackStatus = storedStatus || 'active';
          setUserRole(fallbackRole);
          setShopName(fallbackShop);
          setUserStatus(fallbackStatus);
        }
      } else {
        // User is logged out
        setUser(null);
        setUserRole(null);
        setShopName(null);
        setUserStatus('active');
        if (typeof window !== "undefined") {
          localStorage.removeItem("userRole");
          localStorage.removeItem("shopName");
          localStorage.removeItem("userStatus");
        }
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  return { user, userRole, shopName, userStatus, loading };
}
