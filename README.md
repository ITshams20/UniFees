# UniFees — جامعة وارث الأنبياء (عليه السلام)

Official Electronic Tuition Fee, Discount Application, Smart Chatbot, and Human Employee Support Portal for **University of Warith Al-Anbiyaa (جامعة وارث الأنبياء عليه السلام)** with Arabic RTL default, English LTR support, and IQD currency accounting.

## Setup & Running

1. Install dependencies:
   ```bash
   npm install
   ```
2. Optional environment configuration (`.env` / Secrets panel):
   - `GEMINI_API_KEY` (optional): enables Gemini-powered responses in UniFees Assistant; when omitted or unavailable, the rule-based FAQ and scoped account assistant handles all inquiries automatically.
   - `SESSION_SECRET` (optional): HMAC session signing secret (automatically falls back to a secure random key per server instance).
3. Start development server on port 3000:
   ```bash
   npm run dev
   ```
4. Build for production:
   ```bash
   npm run build
   npm start
   ```

## Demo Test Accounts (Password for all: `Warith@2026`)

| Role | Username | Description |
| :--- | :--- | :--- |
| Student | `student1` | Engineering student with an under-review application, payments, and support ticket |
| Student | `student2` | Medicine student with an approved siblings discount applied to tuition ledger |
| Student | `student3` | Evening study student with a saved application draft |
| Registration | `registration1` | Registration & student affairs verification officer |
| Finance | `finance1` | Finance officer for discount ledger application and IQD payment receipts |
| Support | `support1` | Human support agent inbox for student inquiries |
| Administrator | `admin` | System & policy manager (policies, academic years, chatbot KB, analytics, audit logs) |
