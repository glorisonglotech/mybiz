import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Search, QrCode, Trash2, Pencil } from "lucide-react";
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

const emptyProduct = {
  name: "",
  sku: "",
  category: "",
  stockQuantity: "",
  reorderLevel: "",
  price: "",
  supplierName: "",
  description: "",
};

const REQUIRED = ["name", "sku", "category", "stockQuantity", "price", "supplierName"];

/* -------------------- Helpers -------------------- */

const stockOf = (p) => Number(p.stockQuantity ?? p.stock) || 0;
const reorderOf = (p) => Number(p.reorderLevel) || 0;

const statusOf = (p) => {
  const stock = stockOf(p);
  if (stock === 0) return "out";
  if (stock <= reorderOf(p)) return "low";
  return "in";
};

const formatMoney = (n) => `KES ${Math.round(n || 0).toLocaleString("en-KE")}`;

const authHeaders = () => ({
  Authorization: `Bearer ${localStorage.getItem("token")}`,
  "Content-Type": "application/json",
});

const toPayload = (p) => {
  const stock = Number(p.stockQuantity);
  return {
    ...p,
    stockQuantity: stock,
    stock,
    reorderLevel: Number(p.reorderLevel) || 0,
    price: Number(p.price),
  };
};

const inputClass =
  "h-12 rounded-xl border-2 border-gray-200 bg-white px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0";
const labelClass = "text-base font-semibold text-foreground";

/* -------------------- Small components -------------------- */

function StatusPill({ status }) {
  const map = {
    in: { label: "In stock", cls: "bg-accent text-accent-foreground", dot: "bg-primary" },
    low: { label: "Low stock", cls: "bg-amber-100 text-amber-900", dot: "bg-amber-500" },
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

function ProductForm({ values, onChange, idPrefix, categories }) {
  const set = (field) => (e) => onChange(field, e.target.value);

  return (
    <div className="grid gap-5 py-2">
      <Field id={`${idPrefix}-name`} label="Product name">
        <Input
          id={`${idPrefix}-name`}
          className={inputClass}
          placeholder="e.g. Cement 50kg"
          value={values.name ?? ""}
          onChange={set("name")}
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${idPrefix}-sku`} label="SKU">
          <Input
            id={`${idPrefix}-sku`}
            className={inputClass}
            placeholder="Product code"
            value={values.sku ?? ""}
            onChange={set("sku")}
          />
        </Field>
        <Field id={`${idPrefix}-category`} label="Category">
          <Input
            id={`${idPrefix}-category`}
            className={inputClass}
            list={`${idPrefix}-categories`}
            placeholder="e.g. Building"
            value={values.category ?? ""}
            onChange={set("category")}
          />
          <datalist id={`${idPrefix}-categories`}>
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${idPrefix}-stock`} label="Stock quantity">
          <Input
            id={`${idPrefix}-stock`}
            type="number"
            min="0"
            className={inputClass}
            placeholder="e.g. 25"
            value={values.stockQuantity ?? ""}
            onChange={set("stockQuantity")}
          />
        </Field>
        <Field id={`${idPrefix}-reorder`} label="Reorder level">
          <Input
            id={`${idPrefix}-reorder`}
            type="number"
            min="0"
            className={inputClass}
            placeholder="e.g. 10"
            value={values.reorderLevel ?? ""}
            onChange={set("reorderLevel")}
          />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${idPrefix}-price`} label="Price (KES)">
          <Input
            id={`${idPrefix}-price`}
            type="number"
            min="0"
            step="1"
            className={inputClass}
            placeholder="e.g. 650"
            value={values.price ?? ""}
            onChange={set("price")}
          />
        </Field>
        <Field id={`${idPrefix}-supplier`} label="Supplier">
          <Input
            id={`${idPrefix}-supplier`}
            className={inputClass}
            placeholder="Supplier name"
            value={values.supplierName ?? ""}
            onChange={set("supplierName")}
          />
        </Field>
      </div>

      <Field id={`${idPrefix}-description`} label="Description (optional)">
        <Textarea
          id={`${idPrefix}-description`}
          className="min-h-[88px] resize-none rounded-xl border-2 border-gray-200 bg-white px-4 py-3 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
          value={values.description ?? ""}
          onChange={set("description")}
        />
      </Field>
    </div>
  );
}

const dialogClass = "max-h-[90vh] overflow-y-auto rounded-3xl border-0 p-7 sm:max-w-lg sm:p-8";
const dialogTitleClass = "text-2xl font-extrabold tracking-tight";
const cancelBtn = "h-11 rounded-full px-6 text-base font-semibold";
const primaryBtn = "h-11 rounded-full px-6 text-base font-semibold text-white";

/* -------------------- Page -------------------- */

const Inventory = () => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newProduct, setNewProduct] = useState(emptyProduct);

  const [editProduct, setEditProduct] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [isScanOpen, setIsScanOpen] = useState(false);
  const [scanned, setScanned] = useState("");

  useEffect(() => {
    const fetchProducts = async () => {
      const token = localStorage.getItem("token");
      if (!token) {
        toast.error("Please log in to view your products.");
        setLoading(false);
        return;
      }

      try {
        const response = await api.get("/products", { headers: authHeaders() });
        setProducts(Array.isArray(response.data) ? response.data : []);
      } catch (error) {
        if (error.response?.status === 401) {
          toast.error("Unauthorized: please log in again.");
        } else {
          toast.error("Error fetching products. Please try again later.");
        }
        console.error("Error fetching products:", error);
      } finally {
        setLoading(false);
      }
    };

    fetchProducts();
  }, []);

  /* ---- Derived numbers ---- */

  const categories = useMemo(
    () =>
      [...new Set(products.map((p) => p.category).filter(Boolean))].sort(),
    [products]
  );

  const counts = useMemo(() => {
    const c = { all: products.length, low: 0, out: 0 };
    products.forEach((p) => {
      const s = statusOf(p);
      if (s === "low") c.low += 1;
      if (s === "out") c.out += 1;
    });
    return c;
  }, [products]);

  const totalValue = useMemo(
    () => products.reduce((sum, p) => sum + (Number(p.price) || 0) * stockOf(p), 0),
    [products]
  );

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      const matchesSearch =
        !term ||
        (p.name || "").toLowerCase().includes(term) ||
        (p.sku || "").toLowerCase().includes(term);
      const matchesCategory = categoryFilter === "all" || p.category === categoryFilter;
      const matchesStatus = statusFilter === "all" || statusOf(p) === statusFilter;
      return matchesSearch && matchesCategory && matchesStatus;
    });
  }, [products, searchTerm, categoryFilter, statusFilter]);

  /* ---- Actions ---- */

  const validate = (p) => {
    if (REQUIRED.some((f) => !p[f]?.toString().trim())) {
      toast.error("Please fill in all required fields.");
      return false;
    }
    return true;
  };

  const handleAdd = async () => {
    if (!validate(newProduct)) return;

    setSaving(true);
    try {
      const response = await api.post("/products", toPayload(newProduct), {
        headers: authHeaders(),
      });
      setProducts((prev) => [...prev, response.data]);
      setNewProduct(emptyProduct);
      setIsAddOpen(false);
      toast.success("Product added.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Error adding product.");
      console.error("Error adding product:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdate = async () => {
    if (!editProduct || !validate(editProduct)) return;

    setSaving(true);
    try {
      const response = await api.put(
        `/products/${editProduct._id}`,
        toPayload(editProduct),
        { headers: authHeaders() }
      );
      setProducts((prev) =>
        prev.map((p) => (p._id === response.data._id ? response.data : p))
      );
      setEditProduct(null);
      toast.success("Product updated.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Error updating product.");
      console.error("Error updating product:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;

    setSaving(true);
    try {
      await api.delete(`/products/${deleteTarget._id}`, { headers: authHeaders() });
      setProducts((prev) => prev.filter((p) => p._id !== deleteTarget._id));
      setDeleteTarget(null);
      toast.success("Product deleted.");
    } catch (error) {
      toast.error(error.response?.data?.error || "Error deleting product.");
      console.error("Error deleting product:", error);
    } finally {
      setSaving(false);
    }
  };

  const findBySku = () => {
    const code = scanned.trim().toLowerCase();
    if (!code) return;

    const product = products.find((p) => p.sku?.toLowerCase() === code);
    if (product) {
      toast.success(`Found: ${product.name}`);
      setEditProduct({ ...product });
      setIsScanOpen(false);
      setScanned("");
    } else {
      toast.error("No product with that SKU or barcode.");
    }
  };

  const statusTabs = [
    { id: "all", label: "All", count: counts.all },
    { id: "low", label: "Low stock", count: counts.low },
    { id: "out", label: "Out of stock", count: counts.out },
  ];

  return (
    <div className="space-y-10 pb-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-4xl font-extrabold leading-[1.05] tracking-tight text-foreground sm:text-5xl">
            What&rsquo;s on <span className="text-muted-foreground">the shelves.</span>
          </h1>
          <p className="mt-3 text-lg text-muted-foreground">
            Products, stock levels and suppliers in one list.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            className="h-11 rounded-full px-5 text-base font-semibold"
            onClick={() => setIsScanOpen(true)}
          >
            <QrCode className="mr-2 h-4 w-4" aria-hidden="true" />
            Find by barcode
          </Button>
          <Button
            className="h-11 rounded-full px-6 text-base font-semibold text-white shadow-[0_5px_0_0_rgb(0_0_0/0.18)] transition-all hover:translate-y-[2px] hover:shadow-[0_3px_0_0_rgb(0_0_0/0.18)]"
            onClick={() => setIsAddOpen(true)}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            Add product
          </Button>
        </div>
      </div>

      {/* Numbers */}
      <section aria-label="Stock summary" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col justify-between rounded-3xl bg-stone-950 p-7 text-white sm:col-span-2">
          <p className="text-base font-medium text-white/70">Value of stock on hand</p>
          <div className="mt-10">
            <p className="break-words text-4xl font-extrabold leading-none tracking-tight text-white sm:text-5xl">
              {formatMoney(totalValue)}
            </p>
            <p className="mt-4 text-base text-white/70">
              {counts.all === 0
                ? "No products yet"
                : `Across ${counts.all.toLocaleString()} ${counts.all === 1 ? "product" : "products"}`}
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
          <p className="text-base font-medium text-muted-foreground">Running low</p>
          <div className="mt-8">
            <p className="text-4xl font-extrabold tabular-nums tracking-tight text-foreground">
              {counts.low}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">At or below reorder level</p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-gray-200 bg-white p-6">
          <p className="text-base font-medium text-muted-foreground">Out of stock</p>
          <div className="mt-8">
            <p
              className={cn(
                "text-4xl font-extrabold tabular-nums tracking-tight",
                counts.out > 0 ? "text-destructive" : "text-foreground"
              )}
            >
              {counts.out}
            </p>
            <p className="mt-2 text-sm text-muted-foreground">Need restocking</p>
          </div>
        </div>
      </section>

      {/* Filters */}
      <section>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1 lg:max-w-sm">
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Search products"
              placeholder="Search by name or SKU"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-11 rounded-full border-2 border-gray-200 bg-white pl-11 text-base focus-visible:border-foreground focus-visible:bg-white focus-visible:ring-0"
            />
          </div>

          <select
            aria-label="Category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-11 rounded-full border-2 border-gray-200 bg-white px-5 text-base font-medium text-foreground outline-none focus:border-foreground"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <div role="group" aria-label="Stock status" className="flex flex-wrap rounded-full border border-gray-200 bg-white p-1">
            {statusTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={statusFilter === tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  "rounded-full px-4 py-2 text-base font-semibold transition-colors",
                  statusFilter === tab.id
                    ? "bg-foreground text-white"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {tab.label}
                <span className="ml-2 tabular-nums opacity-70">{tab.count}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="mt-6 overflow-x-auto">
          {loading ? (
            <div className="space-y-3" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-16 animate-pulse rounded-2xl border border-gray-200 bg-white" />
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="flex flex-col items-center rounded-3xl border border-gray-200 bg-white px-6 py-16 text-center">
              <p className="text-2xl font-bold tracking-tight text-foreground">
                Your shelves are empty.
              </p>
              <p className="mt-2 max-w-sm text-base text-muted-foreground">
                Add your first product and it will show up here with its stock level.
              </p>
              <Button
                className="mt-6 h-11 rounded-full px-6 text-base font-semibold text-white"
                onClick={() => setIsAddOpen(true)}
              >
                <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                Add product
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <p className="rounded-3xl border border-gray-200 bg-white px-6 py-12 text-center text-base text-muted-foreground">
              Nothing matches those filters.
            </p>
          ) : (
            <table className="w-full min-w-[760px] text-left text-base">
              <thead>
                <tr className="border-b border-border">
                  {["Product", "Category", "Stock", "Price", "Supplier", "Status", ""].map(
                    (h, i) => (
                      <th
                        key={i}
                        scope="col"
                        className="px-3 py-3 font-mono text-sm font-medium uppercase tracking-widest text-muted-foreground"
                      >
                        {h || <span className="sr-only">Actions</span>}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.map((product, index) => (
                  <tr
                    key={product._id || `product-${index}`}
                    className="border-b border-border transition-colors last:border-0 hover:bg-gray-50"
                  >
                    <td className="px-3 py-4">
                      <p className="font-semibold text-foreground">{product.name}</p>
                      <p className="font-mono text-sm text-muted-foreground">{product.sku}</p>
                    </td>
                    <td className="px-3 py-4 text-foreground">{product.category}</td>
                    <td className="px-3 py-4">
                      <p className="font-bold tabular-nums text-foreground">{stockOf(product)}</p>
                      <p className="text-sm text-muted-foreground">
                        reorder at {reorderOf(product)}
                      </p>
                    </td>
                    <td className="px-3 py-4 font-semibold tabular-nums text-foreground">
                      {formatMoney(Number(product.price))}
                    </td>
                    <td className="px-3 py-4 text-muted-foreground">{product.supplierName}</td>
                    <td className="px-3 py-4">
                      <StatusPill status={statusOf(product)} />
                    </td>
                    <td className="px-3 py-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setEditProduct({ ...product })}
                          aria-label={`Edit ${product.name}`}
                          className="flex h-10 items-center gap-2 rounded-full px-4 text-base font-semibold text-foreground transition-colors hover:bg-gray-100"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                          Edit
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Add product */}
      <Dialog open={isAddOpen} onOpenChange={setIsAddOpen}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Add a product</DialogTitle>
            <DialogDescription className="text-base">
              Register a new product in your inventory.
            </DialogDescription>
          </DialogHeader>
          <ProductForm
            idPrefix="new"
            values={newProduct}
            categories={categories}
            onChange={(field, value) => setNewProduct((prev) => ({ ...prev, [field]: value }))}
          />
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setIsAddOpen(false)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={handleAdd} disabled={saving}>
              {saving ? "Adding..." : "Add product"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit product */}
      <Dialog open={!!editProduct} onOpenChange={(open) => !open && setEditProduct(null)}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Edit product</DialogTitle>
            <DialogDescription className="text-base">Update the product details.</DialogDescription>
          </DialogHeader>
          {editProduct && (
            <ProductForm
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
            <Button className={primaryBtn} onClick={handleUpdate} disabled={saving}>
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
                ? `${deleteTarget.name} will be removed from your inventory. This can't be undone.`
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

      {/* Find by barcode */}
      <Dialog
        open={isScanOpen}
        onOpenChange={(open) => {
          setIsScanOpen(open);
          if (!open) setScanned("");
        }}
      >
        <DialogContent className="rounded-3xl border-0 p-7 sm:max-w-md sm:p-8">
          <DialogHeader>
            <DialogTitle className={dialogTitleClass}>Find by barcode</DialogTitle>
            <DialogDescription className="text-base">
              Scan with a barcode reader, or type the SKU and press Enter.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 py-2">
            <Label htmlFor="barcode" className={labelClass}>
              Barcode or SKU
            </Label>
            <Input
              id="barcode"
              className={inputClass}
              placeholder="Scan or type here"
              value={scanned}
              onChange={(e) => setScanned(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  findBySku();
                }
              }}
              autoFocus
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="ghost" className={cancelBtn} onClick={() => setIsScanOpen(false)}>
              Cancel
            </Button>
            <Button className={primaryBtn} onClick={findBySku}>
              <Search className="mr-2 h-4 w-4" aria-hidden="true" />
              Find product
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Inventory;