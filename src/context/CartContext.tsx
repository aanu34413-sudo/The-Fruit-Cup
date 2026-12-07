import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { computeBagTotals } from "@/utils/cart";

export interface CartItem {
  variantId: string;
  productId: string;
  productSlug: string;
  productName: string;
  variantLabel: string;
  unitType: string;
  unitPricePaise: number;
  quantity: number;
}

export interface CartQuoteItemUpdate {
  variantId: string;
  productName?: string;
  variantLabel?: string;
  unitType?: string;
  unitPricePaise?: number;
  available: boolean;
}

interface CartContextValue {
  items: CartItem[];
  itemCount: number;
  subtotalPaise: number;
  addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => void;
  updateQuantity: (variantId: string, quantity: number) => void;
  removeItem: (variantId: string) => void;
  syncItemPrices: (updates: readonly CartQuoteItemUpdate[]) => void;
  clearCart: () => void;
}

const STORAGE_KEY = "tfc_cart_v1";
const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }, [items]);

  const addItem = useCallback((item: Omit<CartItem, "quantity">, quantity = 1) => {
    setItems((prev) => {
      const idx = prev.findIndex((i) => i.variantId === item.variantId);
      if (idx === -1) return [...prev, { ...item, quantity }];
      return prev.map((entry, i) =>
        i === idx ? { ...entry, quantity: Math.min(99, entry.quantity + quantity) } : entry,
      );
    });
  }, []);

  const updateQuantity = useCallback((variantId: string, quantity: number) => {
    setItems((prev) => {
      if (quantity <= 0) {
        return prev.filter((i) => i.variantId !== variantId);
      }
      return prev.map((i) =>
        i.variantId === variantId ? { ...i, quantity: Math.min(99, quantity) } : i,
      );
    });
  }, []);

  const removeItem = useCallback((variantId: string) => {
    setItems((prev) => prev.filter((i) => i.variantId !== variantId));
  }, []);

  const syncItemPrices = useCallback((updates: readonly CartQuoteItemUpdate[]) => {
    setItems((prev) => {
      let mutated = false;
      const next = prev.map((item) => {
        const match = updates.find((u) => u.variantId === item.variantId && u.available);
        if (!match || match.unitPricePaise === undefined) return item;
        if (
          match.unitPricePaise !== item.unitPricePaise ||
          (match.productName && match.productName !== item.productName) ||
          (match.variantLabel && match.variantLabel !== item.variantLabel)
        ) {
          mutated = true;
          return {
            ...item,
            unitPricePaise: match.unitPricePaise,
            productName: match.productName ?? item.productName,
            variantLabel: match.variantLabel ?? item.variantLabel,
            unitType: match.unitType ?? item.unitType,
          };
        }
        return item;
      });
      return mutated ? next : prev;
    });
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const { itemCount, subtotalPaise } = computeBagTotals(items);

  return (
    <CartContext.Provider
      value={{
        items,
        itemCount,
        subtotalPaise,
        addItem,
        updateQuantity,
        removeItem,
        syncItemPrices,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
