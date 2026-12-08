import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Heart,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import api from "@/lib/api";
import EnhancedProductForm from "@/components/products/EnhancedProductForm";

const emptyForm = {
  id: "",
  name: "",
  description: "",
  price: "",
  category: "",
  stock: "",
  image: "",
  featured: false,
  supplierName: "",
};

/* -------------------- Helpers -------------------- */

const formatMoney = (n) => `KES ${Math.round(Number(n) || 0).toLocaleString("en-KE")}`;

const statusOf = (p) => {
  if (p.stock === 0) return "out";
  if (p.stock <= (p.reorderLevel || 0)) return "low";
  return "in";
};

const inputClass =
  "h-12 rounded-xl border-2 border-transparent bg-secondary px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-background focus-visible:ring-0";
const labelClass = "text-base font-semibold text-foreground";
const dialogClass = "max-h-[90vh] overflow-y-auto rounded-3xl border-0 p-7 sm:max-w-lg sm:p-8";
const dialogTitleClass = "text-2xl font-extrabold tracking-tight";
const cancelBtn = "h-11 rounded-full px-6 text-base font-semibold";
const primaryBtn = "h-11 rounded-full px-6 text-base font-semibold text-white";

/* -------------------- Small components -------------------- */

function StatusPill({ product }) {
  const status = statusOf(product);
  const map = {
    in: { label: `${product.stock} in stock`, cls: "bg-accent text-accent-foreground", dot: "bg-primary" },
    low: { label: `Only ${product.stock} left`, cls: "bg-amber-100 text-amber-900", dot: "bg-amber-500" },
    out: { label: "Out of stock", cls: "bg-destructive/10 text-destructive", dot: "bg-destructive" },
  };
  const s = map[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold",
        s.cls
      )}
    >
      <span className={cn("h-2 w-2 rounded-full", s.dot)} aria-hidden="true" />
      {s.label}
    </span>
  );
}

// Shows the photo, or the first letter of the name if there is none
function ProductImage({ product, className }) {
  const [failed, setFailed] = useState(false);

  if (!product.image || failed) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          "flex items-center justify-center bg-secondary text-6xl font-extrabold text-muted-foreground/50",
          className
        )}
      >
        {(product.name || "?").charAt(0).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={product.image}
      alt={product.name}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("object-cover", className)}
    />
  );
}

function Field({ id, label, children }) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className={labelClass}>
        {label}
      </Label>
      {children}
    </div>
  );
}

function QuickForm({ values, onChange, idPrefix, categories }) {
  const set = (field) => (e) => onChange(field, e.target.value);

  return (
    <div className="grid gap-5 py-2">
      <Field id={`${idPrefix}-name`} label="Product name">
        <Input
          id={`${idPrefix}-name`}
          className={inputClass}
          placeholder="e.g. Cement 50kg"
          value={values.name}
          onChange={set("name")}
        />
      </Field>

      <Field id={`${idPrefix}-description`} label="Description">
        <Textarea
          id={`${idPrefix}-description`}
          className="min-h-[88px] resize-none rounded-xl border-2 border-transparent bg-secondary px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-background focus-visible:ring-0"
          placeholder="What is it, in a sentence or two"
          value={values.description}
          onChange={set("description")}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${idPrefix}-price`} label="Price (KES)">
          <Input
            id={`${idPrefix}-price`}
            type="number"
            min="0"
            className={inputClass}
            placeholder="0"
            value={values.price}
            onChange={set("price")}
          />
        </Field>
        <Field id={`${idPrefix}-stock`} label="Stock">
          <Input
            id={`${idPrefix}-stock`}
            type="number"
            min="0"
            className={inputClass}
            placeholder="0"
            value={values.stock}
            onChange={set("stock")}
          />
        </Field>
      </div>

      <Field id={`${idPrefix}-category`} label="Category">
        <Input
          id={`${idPrefix}-category`}
          className={inputClass}
          list={`${idPrefix}-categories`}
          placeholder="Pick one or type a new one"
          value={values.category}
          onChange={set("category")}
        />
        <datalist id={`${idPrefix}-categories`}>
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>

      <Field id={`${idPrefix}-image`} label="Image link (optional)">
        <Input
          id={`${idPrefix}-image`}
          className={inputClass}
          placeholder="https://example.com/photo.jpg"
          value={values.image}
          onChange={set("image")}
        />
      </Field>

      <Field id={`${idPrefix}-supplier`} label="Supplier (optional)">
        <Input
          id={`${idPrefix}-supplier`}
          className={inputClass}
          placeholder="Supplier name"
          value={values.supplierName}
          onChange={set("supplierName")}
        />
      </Field>
    </div>
  );
}

function WishlistButton({ active, onClick, className }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      aria-label={active ? "Remove from wishlist" : "Add to wishlist"}
      className={cn(
        "flex h-10 w-10 items-center justify-center rounded-full bg-background/90 shadow-sm backdrop-blur transition-colors hover:bg-background",
        active ? "text-primary" : "text-muted-foreground hover:text-foreground",
        className
      )}
    >
      <Heart className={cn("h-5 w-5", active && "fill-current")} aria-hidden="true" />
    </button>
  );
}

/* -------------------- Page -------------------- */

const Products = () => {
  const navigate = useNavigate();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [sortBy, setSortBy] = useState("name");

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newProduct, setNewProduct] = useState(emptyForm);
  const [editProduct, setEditProduct] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);

  const [isEnhancedFormOpen, setIsEnhancedFormOpen] = useState(false);
  const [enhancedFormMode, setEnhancedFormMode] = useState("add");
  const [enhancedFormData, setEnhancedFormData] = useState(null);

  const [wishlist, setWishlist] = useState([]);

  /* ---- Data ---- */

  const fetchProducts = async () => {
    try {
      const response = await api.get("/products");
      const list = Array.isArray(response.data) ? response.data : [];
      setProducts(
        list.map((p) => ({
          id: p._id,
          name: p.name || "",
          description: p.description || "",
          price: Number(p.price) || 0,
          category: p.category || "",
          stock: Number(p.stockQuantity ?? p.stock) || 0,
          reorderLevel: Number(p.reorderLevel) || 0,
          image: p.image || "",
          featured: !!p.featured,
          sku: p.sku,
          supplierName: p.supplierName || "",
        }))
      );
    } catch (error) {
      console.error("Error fetching products:", error);
      toast.error("Failed to load products. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, []);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchProducts();
    setIsRefreshing(false);
    toast.success("Products refreshed");
  };

  const categories = useMemo(
    () => [...new Set(products.map((p) => p.category).filter(Boolean))].sort(),
    [products]
  );

  const visible = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const list = products.filter((p) => {
      const matchesSearch =
        !term ||
        p.name.toLowerCase().includes(term) ||
        p.description.toLowerCase().includes(term);
      const matchesCategory = selectedCategory === "all" || p.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "price-low") return a.price - b.price;
      if (sortBy === "price-high") return b.price - a.price;
      if (sortBy === "stock-low") return a.stock - b.stock;
      return a.name.localeCompare(b.name);
    });
  }, [products, searchTerm, selectedCategory, sortBy]);

  /* ---- Actions ---- */

  const isWishlisted = (id) => wishlist.some((item) => item.id === id);

  const toggleWishlist = async (product) => {
    try {
      if (isWishlisted(product.id)) {
        await api.delete(`/wishlist/${product.id}`);
        setWishlist((prev) => prev.filter((item) => item.id !== product.id));
        toast.success(`${product.name} removed from wishlist`);
      } else {
        await api.post("/wishlist", { productId: product.id });
        setWishlist((prev) => [...prev, product]);
        toast.success(`${product.name} added to wishlist`);
      }
    } catch (error) {
      console.error("Error updating wishlist:", error);
      toast.error("Failed to update wishlist. Please try again.");
    }
  };

  const handleEnhancedFormSubmit = async (formData) => {
    try {
      const productData = {
        name: formData.name,
        description: formData.description,
        price: parseFloat(formData.price),
        category: formData.category,
        subcategory: formData.subcategory,
        brand: formData.brand,
        stockQuantity: parseInt(formData.stock) || 0,
        sku: formData.sku,
        barcode: formData.barcode,
        unit: formData.unit,
        weight: parseFloat(formData.weight) || 0,
        dimensions: formData.dimensions,
        condition: formData.condition,
        status: formData.status,
        supplierName: formData.supplier || "Default Supplier",
        cost: parseFloat(formData.cost) || 0,
        taxRate: parseFloat(formData.taxRate) || 16,
        featured: formData.featured,
        freeShipping: formData.freeShipping,
        allowBackorder: formData.allowBackorder,
        trackInventory: formData.trackInventory,
        image: formData.image || undefined,
        tags: formData.tags,
        specifications: formData.specifications,
        warranty: formData.warranty,
        returnPolicy: formData.returnPolicy,
        minStock: parseInt(formData.minStock) || 0,
        metaTitle: formData.metaTitle,
        metaDescription: formData.metaDescription,
      };

      if (enhancedFormMode === "edit" && enhancedFormData?.id) {
        await api.put(`/products/${enhancedFormData.id}`, productData);
        toast.success("Product updated.");
      } else {
        await api.post("/products", productData);
        toast.success("Product added.");
      }

      await fetchProducts();
      setIsEnhancedFormOpen(false);
      setEnhancedFormData(null);
    } catch (error) {
      console.error("Error saving product:", error);
      toast.error("Failed to save product. Please try again.");
    }
  };

  const validQuick = (p) => {
    if (!p.name || !p.price || !p.category) {
      toast.error("Please fill in the name, price and category.");
      return false;
    }
    return true;
  };

  const handleQuickAdd = async () => {
    if (!validQuick(newProduct)) return;

    setSaving(true);
    try {
      await api.post("/products", {
        name: newProduct.name,
        description: newProduct.description,
        price: parseFloat(newProduct.price),
        category: newProduct.category,
        stockQuantity: parseInt(newProduct.stock) || 0,
        sku: `SKU-${Date.now()}`,
        supplierName: newProduct.supplierName || "Default Supplier",
        image: newProduct.image || undefined,
        featured: newProduct.featured,
      });
      await fetchProducts();
      setNewProduct(emptyForm);
      setIsAddOpen(false);
      toast.success("Product added.");
    } catch (error) {
      console.error("Error adding product:", error);
      toast.error("Failed to add product. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (product) => {
    setSelectedProduct(null);
    setEditProduct({
      id: product.id,
      name: product.name,
      description: product.description,
      price: String(product.price),
      category: product.category,
      stock: String(product.stock),
      image: product.image,
      featured: product.featured,
      supplierName: product.supplierName,
    });
  };

  const handleQuickEdit = async () => {
    if (!editProduct || !validQuick(editProduct)) return;

    setSaving(true);
    try {
      await api.put(`/products/${editProduct.id}`, {
        name: editProduct.name,
        description: editProduct.description,
        price: parseFloat(editProduct.price),
        category: editProduct.category,
        stockQuantity: parseInt(editProduct.stock) || 0,
        supplierName: editProduct.supplierName || "Default Supplier",
        image: editProduct.image || undefined,
        featured: editProduct.featured,
      });
      await fetchProducts();
      setEditProduct(null);
      toast.success("Product updated.");
    } catch (error) {
      console.error("Error updating product:", error);
      toast.error("Failed to update product. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;

    setSaving(true);
    try {
      await api.delete(`/products/${deleteTarget.id}`);
      await fetchProducts();
      setDeleteTarget(null);
      toast.success("Product deleted.");
    } catch (error) {
      console.error("Error deleting product:", error);
      toast.error("Failed to delete product. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const openEnhancedAdd = () => {
    setEnhancedFormMode("add");
    setEnhancedFormData(null);
    setIsEnhancedFormOpen(true);
  };

  return (
    <div className="space-y-10 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            Your catalog, <span className="text-muted-foreground">at a glance.</span>
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            {loading
              ? "Loading your products..."
              : `${products.length.toLocaleString()} ${products.length === 1 ? "product" : "products"} you can sell.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            className="h-11 rounded-full px-5 text-base"
            onClick={handleRefresh}
            disabled={isRefreshing}
          >
            <RefreshCw className={cn("mr-2 h-4 w-4", isRefreshing && "animate-spin")} />
            {isRefreshing ? "Refreshing..." : "Refresh"}
          </Button>
          <Button
            variant="outline"
            className="h-11 rounded-full px-5 text-base font-semibold"
            onClick={() => setIsAddOpen(true)}
          >
            Quick add
          </Button>
          <Button
            className="h-11 rounded-full px-6 text-base font-semibold text-white shadow-[0_5px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_3px_0_0_rgb(0_0_0/0.18)]"
            onClick={openEnhancedAdd}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Add product
          </Button>
        </div>
      </div>

      {/* Filters and shortcuts */}
      <div className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1 lg:max-w-sm">
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Search products"
              placeholder="Search products"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-11 rounded-full border-2 border-transparent bg-secondary pl-11 text-base focus-visible:border-foreground focus-visible:bg-background focus-visible:ring-0"
            />
          </div>

          <select
            aria-label="Category"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="h-11 rounded-full border-2 border-transparent bg-secondary px-5 text-base font-medium text-foreground outline-none focus:border-foreground"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort by"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="h-11 rounded-full border-2 border-transparent bg-secondary px-5 text-base font-medium text-foreground outline-none focus:border-foreground"
          >
            <option value="name">Name</option>
            <option value="price-low">Price: low to high</option>
            <option value="price-high">Price: high to low</option>
            <option value="stock-low">Stock: lowest first</option>
          </select>

          <nav
            aria-label="Related pages"
            className="flex items-center gap-5 text-base font-semibold lg:ml-auto"
          >
            {[
              { label: "Inventory", to: "/dashboard/inventory" },
              { label: "Store", to: "/store" },
              { label: "Orders", to: "/dashboard/ecommerce" },
            ].map((link) => (
              <button
                key={link.to}
                type="button"
                onClick={() => navigate(link.to)}
                className="text-foreground underline decoration-primary decoration-2 underline-offset-4 hover:text-primary"
              >
                {link.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* Catalog */}
      {loading ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-[4/3] animate-pulse rounded-3xl bg-secondary" />
              <div className="h-5 w-2/3 animate-pulse rounded-full bg-secondary" />
              <div className="h-5 w-1/3 animate-pulse rounded-full bg-secondary" />
            </div>
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="flex flex-col items-center rounded-3xl bg-secondary px-6 py-16 text-center">
          <p className="text-2xl font-bold tracking-tight text-foreground">
            Nothing here yet.
          </p>
          <p className="mt-2 max-w-sm text-base text-muted-foreground">
            Add your first product and it will appear in your catalog and your store.
          </p>
          <Button
            className="mt-6 h-11 rounded-full px-6 text-base font-semibold text-white"
            onClick={openEnhancedAdd}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Add product
          </Button>
        </div>
      ) : visible.length === 0 ? (
        <p className="rounded-3xl bg-secondary px-6 py-12 text-center text-base text-muted-foreground">
          No products match your search or category.
        </p>
      ) : (
        <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visible.map((product) => (
            <li key={product.id} className="group">
              <div className="relative overflow-hidden rounded-3xl bg-secondary">
                <button
                  type="button"
                  onClick={() => setSelectedProduct(product)}
                  aria-label={`View ${product.name}`}
                  className="block w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <ProductImage
                    product={product}
                    className="aspect-[4/3] w-full transition-transform duration-300 group-hover:scale-105"
                  />
                </button>

                {product.featured && (
                  <span className="absolute left-3 top-3 rounded-full bg-primary px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                    Featured
                  </span>
                )}

                <WishlistButton
                  active={isWishlisted(product.id)}
                  onClick={() => toggleWishlist(product)}
                  className="absolute right-3 top-3"
                />
              </div>

              <div className="mt-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-bold tracking-tight text-foreground">
                    {product.name}
                  </h3>
                  {product.category && (
                    <p className="mt-0.5 font-mono text-xs uppercase tracking-widest text-muted-foreground">
                      {product.category}
                    </p>
                  )}
                </div>
                <p className="shrink-0 text-lg font-extrabold tabular-nums text-foreground">
                  {formatMoney(product.price)}
                </p>
              </div>

              <div className="mt-3 flex items-center justify-between gap-2">
                <StatusPill product={product} />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(product)}
                    aria-label={`Edit ${product.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(product)}
                    aria-label={`Delete ${product.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Product details */}
      <Dialog open={!!selectedProduct} onOpenChange={(open) => !open && setSelectedProduct(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-3xl border-0 p-6 sm:max-w-3xl sm:p-8">
          {selectedProduct && (
            <>
              <DialogHeader className="sr-only">
                <DialogTitle>{selectedProduct.name}</DialogTitle>
                <DialogDescription>Product details</DialogDescription>
              </DialogHeader>
              <div className="grid gap-8 md:grid-cols-2">
                <div className="overflow-hidden rounded-3xl bg-secondary">
                  <ProductImage product={selectedProduct} className="aspect-square w-full" />
                </div>
                <div className="flex flex-col">
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedProduct.category && (
                      <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                        {selectedProduct.category}
                      </span>
                    )}
                    {selectedProduct.featured && (
                      <span className="rounded-full bg-primary px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                        Featured
                      </span>
                    )}
                  </div>
                  <h2 className="mt-3 text-3xl font-extrabold leading-tight tracking-tight text-foreground">
                    {selectedProduct.name}
                  </h2>
                  <p className="mt-3 text-base leading-relaxed text-muted-foreground">
                    {selectedProduct.description || "No description yet."}
                  </p>

                  <p className="mt-6 text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
                    {formatMoney(selectedProduct.price)}
                  </p>
                  <div className="mt-3">
                    <StatusPill product={selectedProduct} />
                  </div>
                  {selectedProduct.sku && (
                    <p className="mt-4 font-mono text-sm text-muted-foreground">
                      SKU {selectedProduct.sku}
                    </p>
                  )}

                  <div className="mt-8 flex items-center gap-2 md:mt-auto">
                    <Button
                      className={cn(primaryBtn, "flex-1")}
                      onClick={() => openEdit(selectedProduct)}
                    >
                      <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
                      Edit product
                    </Button>
                    <WishlistButton
                      active={isWishlisted(selectedProduct.id)}
                      onClick={() => toggleWishlist(selectedProduct)}
                      className="border border-border"
                    />
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Quick add */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Quick add</DialogTitle>
            <DialogDescription className="text-base">
              The basics only. Use Add product for the full form.
            </DialogDescription>
          </DialogHeader>
          <QuickForm
            idPrefix="new"
            values={newProduct}
            categories={categories}
            onChange={(field, value) => setNewProduct((prev) => ({ ...prev, [field]: value }))}
          />
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setIsAddOpen(false)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleQuickAdd} disabled={saving}>
              {saving ? "Adding..." : "Add product"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit */}
      <Dialog open={!!editProduct} onOpenChange={(open) => !open && setEditProduct(null)}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Edit product</DialogTitle>
            <DialogDescription className="text-base">Update the product details.</DialogDescription>
          </DialogHeader>
          {editProduct && (
            <QuickForm
              idPrefix="edit"
              values={editProduct}
              categories={categories}
              onChange={(field, value) => setEditProduct((prev) => ({ ...prev, [field]: value }))}
            />
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setEditProduct(null)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleQuickEdit} disabled={saving}>
              {saving ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Delete this product?</DialogTitle>
            <DialogDescription className="text-base">
              {deleteTarget
                ? `${deleteTarget.name} will be removed from your catalog. This can't be undone.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setDeleteTarget(null)}>
              Keep it
            </Button>
            <Button
              className="h-11 rounded-full bg-destructive px-6 text-base font-semibold text-white hover:bg-destructive/90"
              onClick={handleDelete}
              disabled={saving}
            >
              {saving ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Full product form */}
      <EnhancedProductForm
        isOpen={isEnhancedFormOpen}
        onClose={() => {
          setIsEnhancedFormOpen(false);
          setEnhancedFormData(null);
        }}
        onSubmit={handleEnhancedFormSubmit}
        initialData={enhancedFormData}
        mode={enhancedFormMode}
      />
    </div>
  );
};

export default Products;