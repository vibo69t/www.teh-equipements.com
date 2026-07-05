import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import { PRODUCTS } from './src/data/products.js'; // Use proper extension since we're in ESM
import { 
  getAllProducts, 
  getProductById, 
  getFilteredProducts, 
  createProduct, 
  updateProduct, 
  deleteProduct,
  getAllCategories,
  createCategory,
  updateCategory,
  updateCategoryImage,
  deleteCategory,
  createUser,
  getUserByEmail,
  getUserByPhone,
  getAllUsers,
  createOffer,
  getAllOffers,
  deleteOffer,
  getSubcategoriesByCategory,
  getAllSubcategories,
  createSubcategory,
  deleteSubcategory
} from './database/db.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.resolve(__dirname, 'dist'));

// Let's create an in-memory store for B2B RFQs (Request For Quotations) to make the app incredibly interactive
interface QuoteItem {
  productId: string;
  quantity: number;
}

interface QuoteRequest {
  id: string;
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  projectType: string;
  timeline: string;
  notes: string;
  items: (QuoteItem & { productName: string; productCode: string })[];
  status: string;
  submittedAt: string;
  customEngineeringSupport: boolean;
  estimatedPricingRange: string;
  specialistNotes?: string;
}

const QUOTE_REQUESTS: QuoteRequest[] = [
  {
    id: "RFQ-5892",
    companyName: "Grand Arch Millwork",
    contactPerson: "Marcus Alistair",
    email: "m.alistair@grandarch.co",
    phone: "+44 20 7946 0958",
    projectType: "Fine Interior Carpentry",
    timeline: "2-4 Weeks",
    notes: "Requires ultra-fine brushless drills and low-vibration jigsaw systems for highly detailed oak cabinet installations.",
    items: [
      { productId: "teh-dd20", quantity: 6, productName: "ApexBrush 20V Cordless Brushless Drill Driver", productCode: "TE-DD20-PRO" },
      { productId: "teh-js750", quantity: 4, productName: "VibeControl 750W Orbital Jig Saw", productCode: "TE-JS750-VIBE" }
    ],
    status: "Formal Proposal Sent",
    submittedAt: new Date(Date.now() - 36 * 60 * 60 * 1000).toISOString(),
    customEngineeringSupport: true,
    estimatedPricingRange: "£1,450.00 - £1,800.00",
    specialistNotes: "Verified inventory availability for both ApexBrush and VibeControl units. Recommended 4.0Ah battery packs for maximum run-time."
  },
  {
    id: "RFQ-6120",
    companyName: "Helios Climate Systems",
    contactPerson: "Sarah Vance",
    email: "s.vance@heliosclimate.org",
    phone: "+44 161 496 0234",
    projectType: "Industrial HVAC Installation",
    timeline: "Immediate",
    notes: "Urgent need for clean-air low-noise compressors and heavy-duty drilling units for commercial project near Edinburgh.",
    items: [
      { productId: "teh-ac50", quantity: 2, productName: "SilentForce 50L Oil-Free Air Compressor", productCode: "TE-AC50-SILENT" },
      { productId: "teh-rh40", quantity: 3, productName: "Vulkan 1600W Heavy SDS-Max Rotary Hammer", productCode: "TE-RH40-MAX" }
    ],
    status: "Under Technical Review",
    submittedAt: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
    customEngineeringSupport: true,
    estimatedPricingRange: "£3,200.00 - £3,950.00",
    specialistNotes: "Our pneumatics team is reviewing the Clean Air Class-0 configuration for the SilentForce tank. Heavy Concrete routing tests pass."
  }
];

// Lazy initialization of GoogleGenAI
let aiInstance: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not defined in the environment. Please add it inside the Settings > Secrets section.');
  }
  if (!aiInstance) {
    aiInstance = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }
  return aiInstance;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // === API ENDPOINTS ===

  // 1. Get entire catalog
  app.get('/api/catalog', (req: Request, res: Response) => {
    const products = getAllProducts();
    res.json({ products });
  });

  // 1.1 Get filtered catalog with price range and category
  app.get('/api/catalog/filter', (req: Request, res: Response) => {
    const { category, minPrice, maxPrice, search } = req.query;
    
    const minPriceNum = minPrice ? parseFloat(minPrice as string) : undefined;
    const maxPriceNum = maxPrice ? parseFloat(maxPrice as string) : undefined;
    
    const products = getFilteredProducts(
      category as string,
      minPriceNum,
      maxPriceNum,
      search as string
    );
    
    res.json({ products });
  });

  // 1.2 Get all categories
  app.get('/api/categories', (req: Request, res: Response) => {
    const categories = getAllCategories();
    res.json({ categories });
  });

  // 1.3 Create category
  app.post('/api/categories', (req: Request, res: Response) => {
    const { name, image } = req.body;
    if (!name) {
      res.status(400).json({ error: 'Category name is required' });
      return;
    }
    
    const success = createCategory(name, image);
    if (success) {
      res.json({ success: true, categories: getAllCategories() });
    } else {
      res.status(400).json({ error: 'Failed to create category' });
    }
  });

  // 1.4 Update category
  app.put('/api/categories/:oldName', (req: Request, res: Response) => {
    const { oldName } = req.params;
    const { newName, image } = req.body;
    
    if (!newName) {
      res.status(400).json({ error: 'New category name is required' });
      return;
    }
    
    const success = updateCategory(oldName, newName, image);
    if (success) {
      res.json({ success: true, categories: getAllCategories() });
    } else {
      res.status(400).json({ error: 'Failed to update category' });
    }
  });

  // 1.4.1 Update category image only
  app.patch('/api/categories/:name/image', (req: Request, res: Response) => {
    const { name } = req.params;
    const { image } = req.body;
    
    if (!image) {
      res.status(400).json({ error: 'Image is required' });
      return;
    }
    
    const success = updateCategoryImage(name, image);
    if (success) {
      res.json({ success: true, categories: getAllCategories() });
    } else {
      res.status(400).json({ error: 'Failed to update category image' });
    }
  });

  // 1.5 Delete category
  app.delete('/api/categories/:name', (req: Request, res: Response) => {
    const { name } = req.params;
    
    const success = deleteCategory(name);
    if (success) {
      res.json({ success: true, categories: getAllCategories() });
    } else {
      res.status(400).json({ error: 'Failed to delete category' });
    }
  });

  // 1.6 User registration
  app.post('/api/users/register', (req: Request, res: Response) => {
    const { name, email, phone, password } = req.body;

    if (!name || !password || (!email && !phone)) {
      res.status(400).json({ error: 'Name, password, and either email or phone are required' });
      return;
    }

    // Check if email already exists
    if (email) {
      const existingUser = getUserByEmail(email);
      if (existingUser) {
        res.status(400).json({ error: 'Email already registered' });
        return;
      }
    }

    // Check if phone already exists
    if (phone) {
      const existingUser = getUserByPhone(phone);
      if (existingUser) {
        res.status(400).json({ error: 'Phone number already registered' });
        return;
      }
    }

    const success = createUser(name, email, phone, password);
    if (success) {
      res.json({ success: true });
    } else {
      res.status(400).json({ error: 'Failed to create user' });
    }
  });

  // 1.7 User login
  app.post('/api/users/login', (req: Request, res: Response) => {
    const { email, phone, password } = req.body;

    if (!password || (!email && !phone)) {
      res.status(400).json({ error: 'Password and either email or phone are required' });
      return;
    }

    let user;
    if (email) {
      user = getUserByEmail(email);
    } else if (phone) {
      user = getUserByPhone(phone);
    }

    if (!user) {
      res.status(401).json({ error: 'User not found. Please register first.' });
      return;
    }

    if (user.password !== password) {
      res.status(401).json({ error: 'Invalid password' });
      return;
    }

    res.json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role
      }
    });
  });

  // 1.8 Get all users (admin only)
  app.get('/api/users', (req: Request, res: Response) => {
    const users = getAllUsers();
    res.json({ users });
  });

  // 1.9 Get all offers
  app.get('/api/offers', (req: Request, res: Response) => {
    const offers = getAllOffers();
    res.json({ offers });
  });

  // 1.10 Create offer
  app.post('/api/offers', (req: Request, res: Response) => {
    const { productId, discountPercentage, validUntil } = req.body;
    
    if (!productId || !discountPercentage) {
      res.status(400).json({ error: 'Product ID and discount percentage are required' });
      return;
    }
    
    const success = createOffer(productId, discountPercentage, validUntil);
    if (success) {
      res.json({ success: true, offers: getAllOffers() });
    } else {
      res.status(400).json({ error: 'Failed to create offer' });
    }
  });

  // 1.11 Delete offer
  app.delete('/api/offers/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    
    const success = deleteOffer(parseInt(id));
    if (success) {
      res.json({ success: true, offers: getAllOffers() });
    } else {
      res.status(400).json({ error: 'Failed to delete offer' });
    }
  });

  // 1.12 Get subcategories by category
  app.get('/api/subcategories/:categoryName', (req: Request, res: Response) => {
    const { categoryName } = req.params;
    const subcategories = getSubcategoriesByCategory(categoryName);
    res.json({ subcategories });
  });

  // 1.13 Get all subcategories
  app.get('/api/subcategories', (req: Request, res: Response) => {
    const subcategories = getAllSubcategories();
    res.json({ subcategories });
  });

  // 1.14 Create subcategory
  app.post('/api/subcategories', (req: Request, res: Response) => {
    const { name, categoryName } = req.body;
    
    if (!name || !categoryName) {
      res.status(400).json({ error: 'Name and category name are required' });
      return;
    }
    
    const success = createSubcategory(name, categoryName);
    if (success) {
      res.json({ success: true, subcategories: getAllSubcategories() });
    } else {
      res.status(400).json({ error: 'Failed to create subcategory' });
    }
  });

  // 1.15 Delete subcategory
  app.delete('/api/subcategories/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    
    const success = deleteSubcategory(parseInt(id));
    if (success) {
      res.json({ success: true, subcategories: getAllSubcategories() });
    } else {
      res.status(400).json({ error: 'Failed to delete subcategory' });
    }
  });

  // 1.6 Create product
  app.post('/api/products', (req: Request, res: Response) => {
    const product = req.body;
    
    const success = createProduct(product);
    if (success) {
      res.json({ success: true, products: getAllProducts() });
    } else {
      res.status(400).json({ error: 'Failed to create product' });
    }
  });

  // 1.7 Update product
  app.put('/api/products/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    const updates = req.body;
    
    const success = updateProduct(id, updates);
    if (success) {
      res.json({ success: true, products: getAllProducts() });
    } else {
      res.status(400).json({ error: 'Failed to update product' });
    }
  });

  // 1.8 Delete product
  app.delete('/api/products/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    
    const success = deleteProduct(id);
    if (success) {
      res.json({ success: true, products: getAllProducts() });
    } else {
      res.status(400).json({ error: 'Failed to delete product' });
    }
  });

  // 2. Submit RFQ (creates a new interactive RFQ status card)
  app.post('/api/quote/submit', (req: Request, res: Response) => {
    try {
      const { companyName, contactPerson, email, phone, projectType, timeline, notes, items, customEngineeringSupport } = req.body;

      if (!companyName || !email || !items || !items.length) {
         res.status(400).json({ error: "Missing required fields (companyName, email, and selected items with quantities)." });
         return;
      }

      // Map incoming line items
      const enrichedItems = items.map((userItem: any) => {
        const found = getProductById(userItem.productId);
        return {
          productId: userItem.productId,
          quantity: userItem.quantity || 1,
          productName: found ? found.name : "Specialized TEH Component",
          productCode: found ? found.code : "TE-SPECIAL-X"
        };
      });

      // Generate realistic price estimates
      let totalQty = enrichedItems.reduce((acc: number, it: any) => acc + it.quantity, 0);
      let calculatedLow = totalQty * 180 + (customEngineeringSupport ? 250 : 0);
      let calculatedHigh = calculatedLow * 1.35;

      const newQuote: QuoteRequest = {
        id: `RFQ-${Math.floor(1000 + Math.random() * 9000)}`,
        companyName,
        contactPerson: contactPerson || "Inquirer",
        email,
        phone: phone || "Not Provided",
        projectType: projectType || "General Construction & Assembly",
        timeline: timeline || "1-2 Weeks",
        notes: notes || "",
        items: enrichedItems,
        status: "Received & Assigned to Specialist",
        submittedAt: new Date().toISOString(),
        customEngineeringSupport: !!customEngineeringSupport,
        estimatedPricingRange: `£${calculatedLow.toFixed(2)} - £${calculatedHigh.toFixed(2)}`,
        specialistNotes: `Automated estimate parsed. Specialist assigned at ${new Date().toLocaleTimeString()}. We are checking stock configuration.`
      };

      QUOTE_REQUESTS.unshift(newQuote);
      res.status(201).json({ success: true, quote: newQuote });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Get all active B2B RFQs
  app.get('/api/quotes', (req: Request, res: Response) => {
    res.json({ quotes: QUOTE_REQUESTS });
  });

  // 4. Gemini Matchmaker (Analyzes project description, matching it against available products, outputting details in JSON)
  app.post('/api/gemini/matchmaker', async (req: Request, res: Response) => {
    try {
      const { projectDescription, industry } = req.body;
      if (!projectDescription) {
         res.status(400).json({ error: "Please provide a project description for the Gemini matchmaker to analyze." });
         return;
      }

      const client = getGeminiClient();

      const systemInstruction = `You are a high-end senior B2B application engineer at TEH Professional Tools & Equipments.
Your job is to read a project description from a client, analyze their implicit high-performance requirements, match them against our catalog of products, and recommend the best technical outfitting.

Here is the exact catalog of TEH Products at your disposal:
${JSON.stringify(getAllProducts(), null, 2)}

You must return a highly structured, valid JSON object following this JSON Schema:
{
  "projectAnalysis": "High-level professional assessment of the client's material and technical hurdles based on their industry context.",
  "recommendedEquipment": [
    {
      "productId": "Matched product ID (must be one of: teh-dd20, teh-id20, teh-cs1800, teh-js750, teh-ac50, teh-rh40)",
      "recommendedQuantity": 2,
      "engineeringJustification": "Specific reason why this model matches their project description. Reference specifications like torque, dB noise, or impact energy.",
      "criticalSetupAdvice": "Specific professional setup advice for using this equipment safely and effectively in their specified environment."
    }
  ],
  "optionalAccessories": [
    {
      "name": "Classy accessory recommend (e.g. 5.0Ah Carbon-Lined Batteries, Fine Hardwood Splinter-Guard blade, Air water-separator attachment)",
      "utility": "Why it elevates safety or surface quality."
    }
  ],
  "estimatedImplementationTimeline": "Expected outfitting, installation, or shipping timeline advice.",
  "specialistSignOff": "A short elegant signature statement wishing them success on behalf of the TEH Technical Design Team."
}

Do not include any greeting or conversational filler before or after the JSON. Return ONLY the raw valid JSON string. No markdown code blocks.`;

      const response = await client.models.generateContent({
        model: "gemini-3.5-flash",
        contents: `Client Industry: ${industry || 'General Craftsmanship'}\nClient Project Statement: "${projectDescription}"`,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          temperature: 0.8
        }
      });

      const responseText = response.text || "{}";
      const parsedMatch = JSON.parse(responseText.trim());

      res.json({ success: true, recommendation: parsedMatch });
    } catch (err: any) {
      console.error("Gemini Matchmaker error:", err);
      res.status(500).json({ error: err.message || "An unexpected error occurred during the technical evaluation." });
    }
  });

  // === PROD VS DEV HANDLERS ===
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa', // Let Vite handle serving index.html automatically
    });
    // Mount Vite dev server middlewares
    app.use(vite.middlewares);
  } else {
    // Serve production static assets
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TEH Server started at http://localhost:${PORT}`);
  });
}

startServer();
