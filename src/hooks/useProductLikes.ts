import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/utils/supabase";

const STORAGE_KEY = "tfc_liked_products_v1";

function readGuestLikes(): string[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeGuestLikes(ids: string[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Tracks liked product IDs in Supabase wishlist_items for signed-in users
 * and falls back to localStorage for guest browsing so Like always responds.
 */
export function useProductLikes() {
  const { user } = useAuth();
  const [guestLikedIds, setGuestLikedIds] = useState<Set<string>>(() => new Set(readGuestLikes()));
  const [dbLikedIds, setDbLikedIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!supabase || !user) return;
    let cancelled = false;

    void supabase
      .from("wishlist_items")
      .select("product_id")
      .eq("user_id", user.id)
      .then(({ data, error }) => {
        if (cancelled || error) return;
        setDbLikedIds(new Set((data ?? []).map((row) => String(row.product_id))));
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const likedIds = supabase && user ? dbLikedIds : guestLikedIds;

  const toggleLike = useCallback(
    async (productId: string, productName: string): Promise<string> => {
      if (!supabase || !user) {
        const next = new Set(readGuestLikes());
        const removing = next.has(productId);
        if (removing) {
          next.delete(productId);
        } else {
          next.add(productId);
        }
        writeGuestLikes(Array.from(next));
        setGuestLikedIds(next);
        return removing
          ? `Removed ${productName} from liked items.`
          : `Liked ${productName}. Sign in on Account to save to your wishlist.`;
      }

      const { data: existing, error: fetchErr } = await supabase
        .from("wishlist_items")
        .select("id")
        .eq("user_id", user.id)
        .eq("product_id", productId)
        .maybeSingle();

      if (fetchErr) {
        return `Could not update liked item: ${fetchErr.message}`;
      }

      if (existing) {
        const { error: delErr } = await supabase
          .from("wishlist_items")
          .delete()
          .eq("id", existing.id);
        if (delErr) {
          return `Could not remove like: ${delErr.message}`;
        }
        setDbLikedIds((prev) => {
          const next = new Set(prev);
          next.delete(productId);
          return next;
        });
        return `Removed ${productName} from liked items.`;
      }

      const { error: insErr } = await supabase
        .from("wishlist_items")
        .insert({ user_id: user.id, product_id: productId });

      if (insErr) {
        return `Could not save like: ${insErr.message}`;
      }

      setDbLikedIds((prev) => {
        const next = new Set(prev);
        next.add(productId);
        return next;
      });
      return `Liked ${productName} and saved to your wishlist.`;
    },
    [user],
  );

  return { likedIds, toggleLike };
}
