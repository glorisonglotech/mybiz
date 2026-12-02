import React, { useState } from "react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { toast } from "sonner";

const CONTACT_EMAIL = "hello@mybiz.com";

const details = [
  {
    label: "Email",
    value: CONTACT_EMAIL,
    href: `mailto:${CONTACT_EMAIL}`,
  },
  {
    label: "Phone",
    value: "+254 700 123 456",
    href: "tel:+254700123456",
  },
  {
    label: "Office",
    value: "Nairobi, Kenya",
    href: null,
  },
  {
    label: "Hours",
    value: "Monday to Friday, 8:00 – 18:00 EAT",
    href: null,
  },
];

function Contact() {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    company: "",
    message: "",
  });

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    if (!formData.name || !formData.email || !formData.message) {
      toast.error("Please fill in your name, email and message.");
      return;
    }

    // No mail server is connected to this site, so hand the message to the
    // visitor's own email client instead of pretending it was sent.
    const subject = `Website enquiry from ${formData.name}`;
    const body = [
      `Name: ${formData.name}`,
      `Email: ${formData.email}`,
      formData.company ? `Company: ${formData.company}` : null,
      "",
      formData.message,
    ]
      .filter(Boolean)
      .join("\n");

    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`;

    toast.success("Opening your email app to finish sending the message.");
  };

  return (
    <div className="min-h-screen bg-white">
      <Navbar />

      <section className="border-b border-neutral-200 bg-white">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8 lg:py-24">
          <p className="text-[15px] font-semibold uppercase tracking-[0.14em] text-brand">
            Contact
          </p>
          <h1 className="mt-6 max-w-3xl text-[42px] font-bold leading-[1.08] tracking-tight text-neutral-950 sm:text-5xl lg:text-[56px]">
            Talk to the people who build it.
          </h1>
          <p className="mt-7 max-w-2xl text-xl leading-relaxed text-neutral-700">
            Questions about a workflow, a paid plan or moving your data across?
            Send a message and we will answer directly.
          </p>
        </div>
      </section>

      <section className="bg-white py-20">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-16 px-5 sm:px-8 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <h2 className="text-2xl font-semibold text-neutral-950">
              How to reach us
            </h2>
            <dl className="mt-8">
              {details.map((detail) => (
                <div
                  key={detail.label}
                  className="border-t border-neutral-200 py-5"
                >
                  <dt className="text-base font-semibold uppercase tracking-[0.12em] text-neutral-500">
                    {detail.label}
                  </dt>
                  <dd className="mt-1.5 text-lg text-neutral-900">
                    {detail.href ? (
                      <a
                        href={detail.href}
                        className="text-brand hover:underline"
                      >
                        {detail.value}
                      </a>
                    ) : (
                      detail.value
                    )}
                  </dd>
                </div>
              ))}
            </dl>

            <p className="mt-8 text-base leading-relaxed text-neutral-600">
              Existing customers can also raise a support ticket from inside the
              dashboard, where the conversation stays attached to the business.
            </p>
          </div>

          <div>
            <h2 className="text-2xl font-semibold text-neutral-950">
              Send a message
            </h2>
            <p className="mt-2 text-lg text-neutral-600">
              This opens your own email app with the message ready to send.
            </p>

            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="name"
                    className="block text-base font-medium text-neutral-900"
                  >
                    Full name *
                  </label>
                  <input
                    id="name"
                    name="name"
                    value={formData.name}
                    onChange={handleInputChange}
                    required
                    className="mt-2 h-12 w-full rounded-md border border-neutral-300 bg-white px-3 text-lg text-neutral-950 outline-none focus:border-brand"
                  />
                </div>
                <div>
                  <label
                    htmlFor="email"
                    className="block text-base font-medium text-neutral-900"
                  >
                    Email *
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    value={formData.email}
                    onChange={handleInputChange}
                    required
                    className="mt-2 h-12 w-full rounded-md border border-neutral-300 bg-white px-3 text-lg text-neutral-950 outline-none focus:border-brand"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="company"
                  className="block text-base font-medium text-neutral-900"
                >
                  Business name
                </label>
                <input
                  id="company"
                  name="company"
                  value={formData.company}
                  onChange={handleInputChange}
                  className="mt-2 h-12 w-full rounded-md border border-neutral-300 bg-white px-3 text-lg text-neutral-950 outline-none focus:border-brand"
                />
              </div>

              <div>
                <label
                  htmlFor="message"
                  className="block text-base font-medium text-neutral-900"
                >
                  Message *
                </label>
                <textarea
                  id="message"
                  name="message"
                  value={formData.message}
                  onChange={handleInputChange}
                  required
                  rows={6}
                  className="mt-2 w-full rounded-md border border-neutral-300 bg-white p-3 text-lg text-neutral-950 outline-none focus:border-brand"
                />
              </div>

              <button
                type="submit"
                className="rounded-md bg-brand px-7 py-3.5 text-lg font-semibold text-white transition-colors hover:bg-brand-dark"
              >
                Open email app
              </button>
            </form>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}

export default Contact;
