"use server";

import { connectToDatabase } from "../database/mongoose";
import { User } from "../models/User";
import { generateToken, setAuthCookie, clearAuthCookie } from "../utils/jwt";
import { hashPassword, verifyPassword } from "../utils/password";
import { LoginSchema, RegisterSchema, normalizeIndianPhone } from "../schemas/auth";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";

function buildPhoneMatchFilter(digits: string) {
  const spacedRegex = new RegExp(`${digits.split("").join("[\\s-]*")}$`);
  return {
    $or: [{ phone: digits }, { phone: spacedRegex }],
    deletedAt: null,
  };
}

export const registerUser = async (formData: any) => {
  try {
    const validated = RegisterSchema.safeParse({
      ...formData,
      phone: formData?.phone || "",
      email: formData?.email?.trim().toLowerCase() || "",
    });

    if (!validated.success) {
      const firstErr = validated.error.issues[0]?.message;
      return {
        error:
          firstErr ||
          "Invalid input data. Enter your name, valid 10-digit mobile number, and password (min 6 characters).",
      };
    }

    const { name, phone, email, password } = validated.data;
    const cleanEmail = email && email.trim() ? email.trim().toLowerCase() : `${phone}@customer.malashree.in`;

    await connectToDatabase();

    // Check duplicate mobile number first
    const existingPhoneUser = await User.findOne(buildPhoneMatchFilter(phone)).lean();
    if (existingPhoneUser) {
      return { error: "An account with this mobile number already exists. Please log in." };
    }

    // Check duplicate email
    const existingEmailUser = await User.findOne({ email: cleanEmail }).lean();
    if (existingEmailUser) {
      return { error: "An account with this email address already exists." };
    }

    const passwordHash = await hashPassword(password);
    const exactAddr = String(formData.exactAddress || "").trim();
    const googleAddr = String(formData.googleAddress || "").trim();
    const combinedAddr =
      [exactAddr, googleAddr].filter(Boolean).join(", ") || String(formData.address || "").trim();

    const user = await User.create({
      name: name.trim(),
      email: cleanEmail,
      phone,
      passwordHash,
      role: "customer",
      address: combinedAddr,
      googleAddress: googleAddr,
      exactAddress: exactAddr || combinedAddr,
    });

    const token = await generateToken({ id: user._id.toString(), role: user.role, email: user.email });
    await setAuthCookie(token);

    return { success: true, role: user.role };
  } catch (error: any) {
    console.error("Registration Error:", error);
    return { error: error.message || "Internal Server Error" };
  }
};

export const loginUser = async (formData: any) => {
  try {
    if (!formData || typeof formData !== "object") {
      return { error: "Invalid login form submission." };
    }

    const rawIdentifier = String(formData.phone || formData.identifier || formData.email || "").trim();
    const rawPassword = String(formData.password || "");

    const validated = LoginSchema.safeParse({
      phone: formData.phone,
      email: formData.email,
      identifier: rawIdentifier,
      password: rawPassword,
    });

    if (!validated.success) {
      return { error: "Enter a valid mobile number and password (minimum 6 characters)." };
    }

    const password = validated.data.password;
    await connectToDatabase();

    let user: any = null;
    const isEmailLogin = rawIdentifier.includes("@");

    if (isEmailLogin) {
      const cleanEmail = rawIdentifier.toLowerCase();
      user = (await User.findOne({ email: cleanEmail, deletedAt: null }).lean()) as any;

      // Auto-create default admin account if logging in as default admin and doesn't exist yet
      if (!user && cleanEmail === "admin@malashree.in" && password === "admin123") {
        const defaultHash = await hashPassword("admin123");
        const createdAdmin = await User.create({
          name: "Malashree Admin",
          email: "admin@malashree.in",
          phone: "9999988888",
          passwordHash: defaultHash,
          role: "admin",
        });
        user = createdAdmin.toObject();
      }

      if (!user) {
        return { error: "Invalid email or password." };
      }
      if (!user.passwordHash) {
        return { error: "Account security update required. Please reset your password." };
      }

      const isValid = await verifyPassword(password, user.passwordHash);
      if (!isValid) {
        return { error: "Invalid email or password." };
      }
    } else {
      const phoneDigits = normalizeIndianPhone(rawIdentifier);
      if (!/^\d{10}$/.test(phoneDigits)) {
        return { error: "Please enter a valid 10-digit mobile number." };
      }

      const candidates = (await User.find(buildPhoneMatchFilter(phoneDigits)).lean()) as any[];
      if (!candidates || candidates.length === 0) {
        return { error: "No account found with this mobile number." };
      }

      for (const candidate of candidates) {
        if (candidate.passwordHash && (await verifyPassword(password, candidate.passwordHash))) {
          user = candidate;
          break;
        }
      }

      if (!user) {
        return { error: "Invalid mobile number or password." };
      }
    }

    // Async lastLogin update (non-blocking)
    User.findByIdAndUpdate(user._id, { lastLogin: new Date() }).exec().catch(() => {});

    // Generate JWT and set HttpOnly Cookie
    const token = await generateToken({ id: user._id.toString(), role: user.role, email: user.email });
    await setAuthCookie(token);

    // Sync kitchen cookie if user has assignedKitchen
    if (user.assignedKitchen) {
      try {
        const cookieStore = await cookies();
        cookieStore.set("assigned_kitchen", user.assignedKitchen.toString(), {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "lax",
          maxAge: 60 * 60 * 24 * 30,
          path: "/",
        });
      } catch (e) {
        console.error("Cookie sync error on login:", e);
      }
    }

    return { success: true, role: user.role };
  } catch (error: any) {
    console.error("Login Error:", error);
    return { error: error.message || "Internal Server Error" };
  }
};

export const logoutUser = async () => {
  await clearAuthCookie();
  try {
    revalidatePath("/");
  } catch (e) {}
};

export const createAdminUser = async (formData: {
  name: string;
  email: string;
  password: string;
  phone?: string;
}) => {
  try {
    if (!formData.name || !formData.email || !formData.password) {
      return { error: "Name, email, and password are required." };
    }
    if (formData.password.length < 6) {
      return { error: "Password must be at least 6 characters." };
    }

    const cleanEmail = formData.email.trim().toLowerCase();

    await connectToDatabase();

    const existing = await User.findOne({ email: cleanEmail }).lean();
    if (existing) {
      return { error: "An account with that email address already exists." };
    }

    const passwordHash = await hashPassword(formData.password);

    await User.create({
      name: formData.name.trim(),
      email: cleanEmail,
      phone: formData.phone?.trim() || "",
      passwordHash,
      role: "admin",
    });

    try {
      revalidatePath("/admin/admins");
    } catch (e) {}

    return { success: true };
  } catch (error: any) {
    console.error("Create Admin Error:", error);
    return { error: error.message || "Internal Server Error" };
  }
};
