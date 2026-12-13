import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Clock, ExternalLink } from "lucide-react";
import { Seo } from "../components/Seo";
import { CmsSlot } from "../components/cms/CmsBlocks";

interface Project {
  id: number;
  title: string;
  category: string;
  tags: string[];
  imageUrl: string;
  projectUrl: string;
  description: string;
}

const projects: Project[] = [
  {
    id: 1,
    title: "Kalika Restaurant",
    category: "Web Development",
    tags: ["React", "Tailwind CSS", "Responsive Design", "UI/UX Design"],
    imageUrl: "/kalika-restaurant.png",
    projectUrl: "http://kalikaresturant.co.in",
    description: "A premium website for a multi-cuisine restaurant featuring online menu browsing, table reservations, and contact details with a rich, responsive interface.",
  },
  {
    id: 2,
    title: "Jai Maa Ambe Fiber Workshop",
    category: "Web Development",
    tags: ["React", "Vite", "Tailwind CSS", "MSME Showcase"],
    imageUrl: "/jai-maa-ambe.png",
    projectUrl: "http://jaimaambe.in",
    description: "An elegant business website showcasing high-quality fiber wedding stages, playground equipments, moldings, and steel fabrication works.",
  },
  {
    id: 3,
    title: "Dynamic Classes",
    category: "Web Development",
    tags: ["React", "Tailwind CSS", "Education", "Responsive Design"],
    imageUrl: "/dynamic-classes.png",
    projectUrl: "https://dynamicclasses1v1.com",
    description: "A modern educational platform website for Dynamic Classes offering courses, enrollment features, and an engaging interface designed to inspire learners.",
  },
  {
    id: 4,
    title: "Brewdipu Shop",
    category: "Web Development",
    tags: ["React", "E-Commerce", "Tailwind CSS", "UI/UX Design"],
    imageUrl: "/brewdipu-shop.png",
    projectUrl: "https://www.brewdipu.shop",
    description: "A premium artisan e-commerce store for Brewdipu Shop, showcasing handcrafted brewed products with a seamless shopping experience and elegant product displays.",
  },
  {
    id: 5,
    title: "AURVYKO",
    category: "Web Development",
    tags: ["Next.js", "E-Commerce", "Luxury Brand", "UI/UX Design"],
    imageUrl: "/aurvyko.png",
    projectUrl: "https://www.aurvyko.com",
    description: "A museum-grade luxury fragrance e-commerce house for AURVYKO — featuring a curated collection of five Eau de Parfum scents, small-batch composition, and an architectural shopping experience built for warm luxury.",
  },
];

export function Portfolio() {
  const [activeCategory, setActiveCategory] = useState("All");
  const categories = ["All", "Web Development", "Mobile Apps", "Cloud Solutions", "UI/UX Design"];

  const filteredProjects = projects.filter((project) => {
    if (activeCategory === "All") return true;
    return project.category === activeCategory;
  });

  return (
    <div className="min-h-screen">
      <Seo
        title="Case Studies"
        description="Explore recent projects shipped by HZ IT Company—web apps, mobile products, cloud platforms, and design systems built for real business outcomes."
        path="/portfolio"
      />
      {/* Hero Section */}
      <section className="relative py-32 bg-gradient-to-br from-blue-900 via-blue-800 to-gray-900 text-white overflow-hidden">
        <div className="absolute inset-0">
          <motion.div
            animate={{
              scale: [1, 1.2, 1],
              rotate: [0, 90, 0],
            }}
            transition={{ duration: 20, repeat: Infinity }}
            className="absolute top-1/4 right-1/4 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl"
          />
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center"
          >
            <h1
              className="text-5xl md:text-6xl font-bold mb-6 font-poppins"
            >
              Our Portfolio
            </h1>
            <p className="text-xl md:text-2xl text-gray-300 max-w-3xl mx-auto">
              Showcasing our expertise through successful projects delivered to clients worldwide.
            </p>
          </motion.div>
        </div>
      </section>

      {/* Filter Section */}
      <section className="py-12 bg-white border-b sticky top-[72px] z-20 backdrop-blur-md bg-white/95">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap justify-center gap-3">
            {categories.map((category) => {
              const isActive = activeCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  onClick={() => setActiveCategory(category)}
                  className={`px-6 py-2.5 rounded-xl font-semibold transition-all duration-200 ${
                    isActive
                      ? "bg-blue-600 text-white shadow-md shadow-blue-500/20"
                      : "bg-gray-50 text-gray-600 border border-gray-200 hover:bg-gray-100"
                  }`}
                >
                  {category}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Projects Grid Section */}
      <section className="py-20 bg-gray-50 min-h-[500px]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <AnimatePresence mode="wait">
            {filteredProjects.length > 0 ? (
              <motion.div
                key="grid"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8"
              >
                {filteredProjects.map((project) => (
                  <motion.div
                    key={project.id}
                    layout
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4 }}
                    className="flex"
                  >
                    <a
                      href={project.projectUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex flex-col w-full bg-white rounded-2xl overflow-hidden border border-gray-150 shadow-sm hover:shadow-xl hover:border-blue-500/20 hover:scale-[1.02] transition-all duration-300"
                    >
                      <div className="relative overflow-hidden aspect-video bg-gray-100 border-b border-gray-100">
                        <img
                          src={project.imageUrl}
                          alt={project.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-gray-900/50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end p-4">
                          <span className="text-white text-xs font-semibold bg-blue-600/90 backdrop-blur-sm px-3 py-1.5 rounded-lg flex items-center gap-1">
                            Visit Website <ExternalLink size={12} />
                          </span>
                        </div>
                      </div>
                      <div className="p-6 flex flex-col flex-grow">
                        <span className="text-xs font-bold text-blue-600 tracking-wider uppercase mb-2 block">
                          {project.category}
                        </span>
                        <h3 className="text-xl font-bold text-gray-900 group-hover:text-blue-600 transition-colors mb-2 font-poppins flex items-center gap-2">
                          {project.title}
                          <ExternalLink size={16} className="text-gray-400 group-hover:text-blue-500 transition-colors" />
                        </h3>
                        <p className="text-gray-600 text-sm mb-6 line-clamp-3">
                          {project.description}
                        </p>
                        <div className="flex flex-wrap gap-1.5 mt-auto">
                          {project.tags.map((tag) => (
                            <span
                              key={tag}
                              className="px-2.5 py-1 bg-gray-50 text-gray-600 rounded-lg text-xs font-semibold border border-gray-100"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </a>
                  </motion.div>
                ))}
              </motion.div>
            ) : (
              <motion.div
                key="empty"
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.4 }}
                className="flex flex-col items-center justify-center text-center py-20"
              >
                <div className="mb-6 flex items-center justify-center w-20 h-20 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600">
                  <Clock size={36} />
                </div>
                <h3 className="text-2xl font-bold text-gray-900 font-poppins mb-2">
                  Coming Soon to {activeCategory}
                </h3>
                <p className="text-gray-500 max-w-md mb-8">
                  We are curating projects for this category. They will be showcased here very soon.
                </p>
                <button
                  onClick={() => setActiveCategory("All")}
                  className="px-5 py-2.5 bg-blue-600 text-white font-semibold rounded-xl hover:bg-blue-700 transition-colors"
                >
                  View All Projects
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* Stats Section */}
      <section className="py-20 bg-gradient-to-br from-blue-900 via-blue-800 to-gray-900 text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
            {[
              { value: "15+", label: "Projects Delivered" },
              { value: "10+", label: "Happy Clients" },
              { value: "99%", label: "Success Rate" },
              { value: "2+", label: "Industry Awards" },
            ].map((stat, index) => (
              <motion.div
                key={index}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: index * 0.1 }}
                className="bg-white/10 backdrop-blur-lg rounded-2xl p-8 border border-white/15 flex flex-col items-center justify-center text-center shadow-lg hover:bg-white/15 transition-all duration-300"
              >
                <div className="text-4xl md:text-5xl font-extrabold text-white font-poppins mb-2 bg-gradient-to-r from-blue-200 to-white bg-clip-text text-transparent">
                  {stat.value}
                </div>
                <div className="text-blue-100 text-sm font-medium tracking-wide uppercase text-center">{stat.label}</div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-20 bg-white">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
          >
            <h2
              className="text-4xl md:text-5xl font-bold mb-6 text-gray-900 font-poppins"
            >
              Have a Project in Mind?
            </h2>
            <p className="text-xl text-gray-600 mb-8">
              Let's collaborate to bring your vision to life with our proven expertise.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <button className="px-8 py-4 bg-gradient-to-r from-blue-600 to-blue-700 text-white rounded-xl font-semibold shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-200">
                Start Your Project
              </button>
              <button className="px-8 py-4 bg-gray-100 text-gray-700 rounded-xl font-semibold hover:bg-gray-200 transition-all duration-200">
                View Case Studies
              </button>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Admin-managed page blocks */}
      <CmsSlot contentKey="page.portfolio" />
    </div>
  );
}