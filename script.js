const storage = {
  users: 'msi_users',
  products: 'msi_products',
  categories: 'msi_categories',
  groups: 'msi_groups',
  current: 'msi_currentUser'
};

const elements = {
  loginForm: document.getElementById('loginForm'),
  registerForm: document.getElementById('registerForm'),
  forgotForm: document.getElementById('forgotForm'),
  productForm: document.getElementById('productForm'),
  currentUserName: document.getElementById('currentUserName'),
  logoutBtn: document.getElementById('logoutBtn'),
  productTableBody: document.getElementById('productTableBody'),
  loginPanel: document.getElementById('loginPanel'),
  registerPanel: document.getElementById('registerPanel'),
  showLoginLink: document.getElementById('showLoginLink'),
  showRegisterLink: document.getElementById('showRegisterLink'),
  productsCount: document.getElementById('productsCount'),
  totalQuantity: document.getElementById('totalQuantity'),
  categoryCount: document.getElementById('categoryCount'),
  groupCount: document.getElementById('groupCount'),
  newProductBtn: document.getElementById('newProductBtn'),
  productModal: document.getElementById('productModal'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  cancelProductBtn: document.getElementById('cancelProductBtn'),
  modalTitle: document.getElementById('modalTitle'),
  formMessage: document.getElementById('formMessage'),
  passwordCheck: document.getElementById('passwordCheck'),
  manageCategoriesBtn: document.getElementById('manageCategoriesBtn'),
  manageGroupsBtn: document.getElementById('manageGroupsBtn'),
  categoryModal: document.getElementById('categoryModal'),
  closeCategoryModalBtn: document.getElementById('closeCategoryModalBtn'),
  cancelCategoryBtn: document.getElementById('cancelCategoryBtn'),
  cancelGroupBtn: document.getElementById('cancelGroupBtn'),
  categoryForm: document.getElementById('categoryForm'),
  groupForm: document.getElementById('groupForm'),
  categoryList: document.getElementById('categoryList'),
  groupList: document.getElementById('groupList'),
  categoryName: document.getElementById('categoryName'),
  groupName: document.getElementById('groupName'),
  categoryId: document.getElementById('categoryId'),
  groupId: document.getElementById('groupId'),
  categoryOptions: document.getElementById('categoryOptions'),
  groupOptions: document.getElementById('groupOptions'),
  showCategoryPanelBtn: document.getElementById('showCategoryPanelBtn'),
  showGroupPanelBtn: document.getElementById('showGroupPanelBtn'),
  categoryModalTitle: document.getElementById('categoryModalTitle')
};

const authInputs = {
  loginUsername: document.getElementById('loginUsername'),
  loginPassword: document.getElementById('loginPassword'),
  registerName: document.getElementById('registerName'),
  registerUsername: document.getElementById('registerUsername'),
  registerEmail: document.getElementById('registerEmail'),
  registerPassword: document.getElementById('registerPassword'),
  registerPasswordConfirm: document.getElementById('registerPasswordConfirm'),
  forgotUsername: document.getElementById('forgotUsername'),
  forgotPassword: document.getElementById('forgotPassword')
};

const productInputs = {
  productId: document.getElementById('productId'),
  productName: document.getElementById('productName'),
  productCategory: document.getElementById('productCategory'),
  productGroup: document.getElementById('productGroup'),
  productQuantity: document.getElementById('productQuantity'),
  productDate: document.getElementById('productDate'),
  productCode: document.getElementById('productCode')
};

function readStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function saveStorage(key, data) {
  localStorage.setItem(key, JSON.stringify(data));
}

function getUsers() {
  return readStorage(storage.users, {});
}

function getProducts() {
  return readStorage(storage.products, []);
}

function getCategories() {
  return readStorage(storage.categories, []);
}

function saveCategories(categories) {
  saveStorage(storage.categories, categories);
}

function getGroups() {
  return readStorage(storage.groups, []);
}

function saveGroups(groups) {
  saveStorage(storage.groups, groups);
}

function getCurrentUser() {
  return localStorage.getItem(storage.current);
}

function setCurrentUser(username) {
  localStorage.setItem(storage.current, username);
}

function removeCurrentUser() {
  localStorage.removeItem(storage.current);
}

function showElement(element) {
  element.classList.remove('hidden');
}

function hideElement(element) {
  element.classList.add('hidden');
}

function redirectToInventory() {
  window.location.href = 'inventory.html';
}

function renderInventory() {
  const products = getProducts();
  const searchValue = document.getElementById('searchInput')?.value.toLowerCase().trim() || '';
  const filteredProducts = products.filter((product) => {
    if (!searchValue) return true;
    const name = (product.name || '').toLowerCase();
    const category = (product.category || '').toLowerCase();
    const group = (product.group || '').toLowerCase();
    const code = (product.code || '').toLowerCase();
    return name.includes(searchValue) || category.includes(searchValue) || group.includes(searchValue) || code.includes(searchValue);
  });

  if (!elements.productTableBody) return;
  elements.productTableBody.innerHTML = '';

  if (!filteredProducts.length) {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td colspan="6" class="empty-state">Nenhum produto encontrado.</td>
    `;
    elements.productTableBody.appendChild(row);
  } else {
    filteredProducts.forEach((product) => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <td>
          <strong>${product.name}</strong>
          <span class="row-meta">${product.code || 'Sem código'}</span>
        </td>
        <td>${product.category}</td>
        <td>${product.group || '—'}</td>
        <td>${product.quantity}</td>
        <td>${product.date || '—'}</td>
        <td class="actions-cell">
          <button class="table-action-btn edit-btn" data-id="${product.id}">Editar</button>
          <button class="table-action-btn delete-btn" data-id="${product.id}">Excluir</button>
        </td>
      `;
      elements.productTableBody.appendChild(row);
    });
  }

  const totalQuantity = filteredProducts.reduce((sum, product) => sum + Number(product.quantity), 0);
  const categories = getCategories();
  const groups = getGroups();

  if (elements.productsCount) elements.productsCount.textContent = filteredProducts.length;
  if (elements.totalQuantity) elements.totalQuantity.textContent = totalQuantity;
  if (elements.categoryCount) elements.categoryCount.textContent = categories.length;
  if (elements.groupCount) elements.groupCount.textContent = groups.length;

  if (elements.manageCategoriesBtn) {
    elements.manageCategoriesBtn.innerHTML = `Categorias <span class="count-badge">${categories.length}</span>`;
  }

  if (elements.manageGroupsBtn) {
    elements.manageGroupsBtn.innerHTML = `Grupos <span class="count-badge">${groups.length}</span>`;
  }
}

function openProductModal(mode, product = null) {
  if (!elements.productForm) return;
  elements.productForm.reset();
  productInputs.productId.value = '';
  productInputs.productDate.value = new Date().toISOString().slice(0, 10);
  elements.modalTitle.textContent = mode === 'edit' ? 'Editar produto' : 'Cadastrar novo produto';

  if (product) {
    productInputs.productId.value = product.id;
    productInputs.productName.value = product.name;
    productInputs.productCategory.value = product.category;
    productInputs.productGroup.value = product.group || '';
    productInputs.productQuantity.value = product.quantity;
    productInputs.productDate.value = product.date || new Date().toISOString().slice(0, 10);
    productInputs.productCode.value = product.code || '';
  }

  showElement(elements.productModal);
}

function closeProductModal() {
  if (elements.productModal) hideElement(elements.productModal);
}

function updateGreeting() {
  const username = getCurrentUser();
  const users = getUsers();
  const current = users[username] || {};
  if (elements.currentUserName) {
    elements.currentUserName.textContent = current.name || username || 'Usuário';
  }
}

function setFormMessage(message, isError = false) {
  if (!elements.formMessage) return;
  elements.formMessage.textContent = message;
  elements.formMessage.classList.toggle('error', isError);
}

function setAuthPanel(panel) {
  if (!elements.loginPanel || !elements.registerPanel) return;

  const showLogin = panel === 'login';
  elements.loginPanel.classList.toggle('hidden', !showLogin);
  elements.registerPanel.classList.toggle('hidden', showLogin);
}

function normalizeUsername(value) {
  return value.trim().toLowerCase();
}

function validateUsername(username) {
  return /^[a-z0-9]{1,10}\.cmed$/i.test(username);
}

function updatePasswordCheck() {
  const password = authInputs.registerPassword?.value || '';
  const confirm = authInputs.registerPasswordConfirm?.value || '';
  if (!elements.passwordCheck) return;

  if (!password && !confirm) {
    elements.passwordCheck.textContent = '';
    return;
  }

  if (password.length < 6) {
    elements.passwordCheck.textContent = 'A senha deve ter pelo menos 6 caracteres.';
    elements.passwordCheck.style.color = '#ff9d9d';
    return;
  }

  if (confirm && password !== confirm) {
    elements.passwordCheck.textContent = 'As senhas não coincidem.';
    elements.passwordCheck.style.color = '#ff9d9d';
    return;
  }

  elements.passwordCheck.textContent = 'As senhas coincidem.';
  elements.passwordCheck.style.color = '#7bd3ff';
}

function renderCategoryOptions() {
  if (!elements.categoryOptions) return;
  const categories = getCategories();
  elements.categoryOptions.innerHTML = '';
  categories.forEach((category) => {
    const option = document.createElement('option');
    option.value = category;
    elements.categoryOptions.appendChild(option);
  });
}

function renderGroupOptions() {
  if (!elements.groupOptions) return;
  const groups = getGroups();
  elements.groupOptions.innerHTML = '';
  groups.forEach((group) => {
    const option = document.createElement('option');
    option.value = group;
    elements.groupOptions.appendChild(option);
  });
}

function renderCategoryList() {
  if (!elements.categoryList) return;
  const categories = getCategories();
  elements.categoryList.innerHTML = '';

  if (!categories.length) {
    const empty = document.createElement('li');
    empty.className = 'category-item';
    empty.textContent = 'Nenhuma categoria cadastrada';
    elements.categoryList.appendChild(empty);
    return;
  }

  categories.forEach((category) => {
    const item = document.createElement('li');
    item.className = 'category-item';
    item.innerHTML = `
      <span class="category-item-label">${category}</span>
      <span class="category-item-actions">
        <button class="category-item-action edit" type="button">Editar</button>
        <button class="category-item-action delete" type="button">Excluir</button>
      </span>
    `;

    const label = item.querySelector('.category-item-label');
    const editButton = item.querySelector('.category-item-action.edit');
    const deleteButton = item.querySelector('.category-item-action.delete');

    label.addEventListener('click', () => {
      if (elements.categoryName) elements.categoryName.value = category;
      if (elements.categoryId) elements.categoryId.value = category;
      Array.from(elements.categoryList.children).forEach((child) => child.classList.remove('active'));
      item.classList.add('active');
    });

    editButton.addEventListener('click', (event) => {
      event.stopPropagation();
      if (elements.categoryName) elements.categoryName.value = category;
      if (elements.categoryId) elements.categoryId.value = category;
      Array.from(elements.categoryList.children).forEach((child) => child.classList.remove('active'));
      item.classList.add('active');
    });

    deleteButton.addEventListener('click', (event) => {
      event.stopPropagation();
      const nextCategories = getCategories().filter((entry) => entry !== category);
      saveCategories(nextCategories);

      const products = getProducts().filter((product) => product.category !== category);
      saveStorage(storage.products, products);

      renderCategoryOptions();
      renderCategoryList();
      renderInventory();
    });

    elements.categoryList.appendChild(item);
  });
}

function renderGroupList() {
  if (!elements.groupList) return;
  const groups = getGroups();
  elements.groupList.innerHTML = '';

  if (!groups.length) {
    const empty = document.createElement('li');
    empty.className = 'category-item';
    empty.textContent = 'Nenhum grupo cadastrado';
    elements.groupList.appendChild(empty);
    return;
  }

  groups.forEach((group) => {
    const item = document.createElement('li');
    item.className = 'category-item';
    item.innerHTML = `
      <span class="category-item-label">${group}</span>
      <span class="category-item-actions">
        <button class="category-item-action edit" type="button">Editar</button>
        <button class="category-item-action delete" type="button">Excluir</button>
      </span>
    `;

    const label = item.querySelector('.category-item-label');
    const editButton = item.querySelector('.category-item-action.edit');
    const deleteButton = item.querySelector('.category-item-action.delete');

    label.addEventListener('click', () => {
      if (elements.groupName) elements.groupName.value = group;
      if (elements.groupId) elements.groupId.value = group;
      Array.from(elements.groupList.children).forEach((child) => child.classList.remove('active'));
      item.classList.add('active');
    });

    editButton.addEventListener('click', (event) => {
      event.stopPropagation();
      if (elements.groupName) elements.groupName.value = group;
      if (elements.groupId) elements.groupId.value = group;
      Array.from(elements.groupList.children).forEach((child) => child.classList.remove('active'));
      item.classList.add('active');
    });

    deleteButton.addEventListener('click', (event) => {
      event.stopPropagation();
      const nextGroups = getGroups().filter((entry) => entry !== group);
      saveGroups(nextGroups);

      const products = getProducts().filter((product) => product.group !== group);
      saveStorage(storage.products, products);

      renderGroupOptions();
      renderGroupList();
      renderInventory();
    });

    elements.groupList.appendChild(item);
  });
}

function openCategoryModal() {
  if (!elements.categoryModal) return;
  if (elements.categoryForm) elements.categoryForm.reset();
  if (elements.groupForm) elements.groupForm.reset();
  if (elements.categoryId) elements.categoryId.value = '';
  if (elements.groupId) elements.groupId.value = '';
  renderCategoryList();
  renderGroupList();
  setActivePanel('category');
  showElement(elements.categoryModal);
}

function closeCategoryModal() {
  if (elements.categoryModal) hideElement(elements.categoryModal);
}

function setActivePanel(panel) {
  if (!elements.categoryForm || !elements.groupForm) return;
  document.querySelectorAll('.panel-form').forEach((form) => form.classList.remove('active'));
  document.querySelectorAll('.switch-btn').forEach((btn) => btn.classList.remove('active'));

  if (panel === 'group') {
    elements.groupForm.classList.add('active');
    elements.showGroupPanelBtn?.classList.add('active');
    if (elements.categoryModalTitle) elements.categoryModalTitle.textContent = 'Gerenciar grupos';
  } else {
    elements.categoryForm.classList.add('active');
    elements.showCategoryPanelBtn?.classList.add('active');
    if (elements.categoryModalTitle) elements.categoryModalTitle.textContent = 'Gerenciar categorias';
  }
}

function saveCategory(event) {
  event.preventDefault();
  if (!elements.categoryName) return;
  const categoryName = elements.categoryName.value.trim();
  if (!categoryName) return;

  const categories = getCategories();
  const currentValue = elements.categoryId?.value || '';

  if (currentValue) {
    const index = categories.findIndex((item) => item === currentValue);
    if (index !== -1) {
      categories[index] = categoryName;
      const products = getProducts();
      products.forEach((product) => {
        if (product.category === currentValue) {
          product.category = categoryName;
        }
      });
      saveStorage(storage.products, products);
    }
  } else if (!categories.includes(categoryName)) {
    categories.push(categoryName);
  }

  saveCategories(categories);
  renderCategoryOptions();
  renderCategoryList();
  closeCategoryModal();
  renderInventory();
}

function saveGroup(event) {
  event.preventDefault();
  if (!elements.groupName) return;
  const groupName = elements.groupName.value.trim();
  if (!groupName) return;

  const groups = getGroups();
  const currentValue = elements.groupId?.value || '';

  if (currentValue) {
    const index = groups.findIndex((item) => item === currentValue);
    if (index !== -1) {
      groups[index] = groupName;
    }
  } else if (!groups.includes(groupName)) {
    groups.push(groupName);
  }

  saveGroups(groups);
  renderGroupOptions();
  renderGroupList();
  closeCategoryModal();
  renderInventory();
}

function createAccount(event) {
  event.preventDefault();
  const users = getUsers();
  const username = normalizeUsername(authInputs.registerUsername.value);
  const name = authInputs.registerName.value.trim();
  const email = authInputs.registerEmail.value.trim();
  const password = authInputs.registerPassword.value;
  const confirmPassword = authInputs.registerPasswordConfirm.value;

  if (!username || !password || !name || !email) {
    setFormMessage('Preencha todos os campos para criar a conta.', true);
    return;
  }

  if (!validateUsername(username)) {
    setFormMessage('Use um usuário no formato nome.cmed, com até 10 caracteres antes do ponto.', true);
    return;
  }

  if (password !== confirmPassword) {
    setFormMessage('As senhas não coincidem.', true);
    return;
  }

  if (users[username]) {
    setFormMessage('Esse usuário já existe. Escolha outro nome.', true);
    return;
  }

  users[username] = { name, email, password };
  saveStorage(storage.users, users);
  setCurrentUser(username);
  setFormMessage('Conta criada com sucesso!');
  setTimeout(redirectToInventory, 600);
}

function loginAccount(event) {
  event.preventDefault();
  const users = getUsers();
  const username = normalizeUsername(authInputs.loginUsername.value);
  const password = authInputs.loginPassword.value;

  if (!username || !password) {
    setFormMessage('Informe usuário e senha.', true);
    return;
  }

  const user = users[username];
  if (!user || user.password !== password) {
    setFormMessage('Usuário ou senha inválidos.', true);
    return;
  }

  setCurrentUser(username);
  setFormMessage('Entrando no inventário...');
  setTimeout(redirectToInventory, 600);
}

function restorePassword(event) {
  event.preventDefault();
  const users = getUsers();
  const username = authInputs.forgotUsername.value.trim();
  const password = authInputs.forgotPassword.value;

  if (!username || !password) {
    setFormMessage('Informe o usuário e a nova senha.', true);
    return;
  }

  if (!users[username]) {
    setFormMessage('Usuário não encontrado.', true);
    return;
  }

  users[username].password = password;
  saveStorage(storage.users, users);
  setFormMessage('Senha atualizada com sucesso.');
  setTimeout(() => {
    window.location.href = 'login.html';
  }, 900);
}

function logout() {
  removeCurrentUser();
  window.location.href = 'login.html';
}

function saveProduct(event) {
  event.preventDefault();
  const products = getProducts();
  const id = productInputs.productId.value;
  const name = productInputs.productName.value.trim();
  const category = productInputs.productCategory.value.trim();
  const group = productInputs.productGroup.value.trim();
  const quantity = Number(productInputs.productQuantity.value);
  const date = productInputs.productDate.value || new Date().toISOString().slice(0, 10);
  const code = productInputs.productCode.value.trim();

  if (!name || !category || !group || quantity < 0) {
    alert('Preencha todos os campos corretamente.');
    return;
  }

  const categories = getCategories();
  if (!categories.includes(category)) {
    categories.push(category);
    saveCategories(categories);
  }

  const groups = getGroups();
  if (!groups.includes(group)) {
    groups.push(group);
    saveGroups(groups);
  }

  if (id) {
    const index = products.findIndex((item) => item.id === id);
    if (index !== -1) {
      products[index] = { id, name, category, group, quantity, date, code };
    }
  } else {
    products.push({
      id: `prod-${Date.now()}`,
      name,
      category,
      group,
      quantity,
      date,
      code
    });
  }

  saveStorage(storage.products, products);
  renderCategoryOptions();
  renderGroupOptions();
  renderCategoryList();
  closeProductModal();
  renderInventory();
}

function deleteProduct(id) {
  if (!confirm('Remover este produto do inventário?')) {
    return;
  }
  const products = getProducts().filter((product) => product.id !== id);
  saveStorage(storage.products, products);
  renderInventory();
}

function handleTableClick(event) {
  const button = event.target.closest('button');
  if (!button) return;
  const id = button.dataset.id;
  if (button.classList.contains('edit-btn')) {
    const products = getProducts();
    const product = products.find((item) => item.id === id);
    if (product) {
      openProductModal('edit', product);
    }
  }

  if (button.classList.contains('delete-btn')) {
    deleteProduct(id);
  }
}

function togglePasswordVisibility(inputId, button) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isHidden = input.type === 'password';
  input.type = isHidden ? 'text' : 'password';
  button.setAttribute('aria-label', isHidden ? 'Ocultar senha' : 'Mostrar senha');
}

function init() {
  if (elements.loginForm) elements.loginForm.addEventListener('submit', loginAccount);
  if (elements.registerForm) elements.registerForm.addEventListener('submit', createAccount);
  if (elements.forgotForm) elements.forgotForm.addEventListener('submit', restorePassword);
  if (elements.logoutBtn) elements.logoutBtn.addEventListener('click', logout);
  if (elements.newProductBtn) elements.newProductBtn.addEventListener('click', () => openProductModal('create'));
  if (elements.closeModalBtn) elements.closeModalBtn.addEventListener('click', closeProductModal);
  if (elements.cancelProductBtn) elements.cancelProductBtn.addEventListener('click', closeProductModal);
  if (elements.productForm) elements.productForm.addEventListener('submit', saveProduct);
  if (elements.productTableBody) elements.productTableBody.addEventListener('click', handleTableClick);
  if (elements.productModal) {
    elements.productModal.addEventListener('click', (event) => {
      if (event.target === elements.productModal) closeProductModal();
    });
  }
  if (elements.showLoginLink) elements.showLoginLink.addEventListener('click', (event) => {
    event.preventDefault();
    setAuthPanel('login');
  });
  if (elements.showRegisterLink) elements.showRegisterLink.addEventListener('click', (event) => {
    event.preventDefault();
    setAuthPanel('register');
  });
  if (elements.manageCategoriesBtn) elements.manageCategoriesBtn.addEventListener('click', openCategoryModal);
  if (elements.manageGroupsBtn) elements.manageGroupsBtn.addEventListener('click', () => {
    openCategoryModal();
    setActivePanel('group');
  });
  if (elements.closeCategoryModalBtn) elements.closeCategoryModalBtn.addEventListener('click', closeCategoryModal);
  if (elements.cancelCategoryBtn) elements.cancelCategoryBtn.addEventListener('click', closeCategoryModal);
  if (elements.cancelGroupBtn) elements.cancelGroupBtn.addEventListener('click', closeCategoryModal);
  if (elements.categoryForm) elements.categoryForm.addEventListener('submit', saveCategory);
  if (elements.groupForm) elements.groupForm.addEventListener('submit', saveGroup);
  if (elements.showCategoryPanelBtn) elements.showCategoryPanelBtn.addEventListener('click', () => setActivePanel('category'));
  if (elements.showGroupPanelBtn) elements.showGroupPanelBtn.addEventListener('click', () => setActivePanel('group'));
  if (elements.categoryModal) {
    elements.categoryModal.addEventListener('click', (event) => {
      if (event.target === elements.categoryModal) closeCategoryModal();
    });
  }

  document.getElementById('searchInput')?.addEventListener('input', renderInventory);
  document.getElementById('searchBtn')?.addEventListener('click', renderInventory);
  document.getElementById('registerPassword')?.addEventListener('input', updatePasswordCheck);
  document.getElementById('registerPasswordConfirm')?.addEventListener('input', updatePasswordCheck);

  document.getElementById('toggleLoginPassword')?.addEventListener('click', (event) => {
    event.preventDefault();
    togglePasswordVisibility('loginPassword', event.currentTarget);
  });

  document.getElementById('toggleRegisterPassword')?.addEventListener('click', (event) => {
    event.preventDefault();
    togglePasswordVisibility('registerPassword', event.currentTarget);
  });

  document.getElementById('toggleRegisterPasswordConfirm')?.addEventListener('click', (event) => {
    event.preventDefault();
    togglePasswordVisibility('registerPasswordConfirm', event.currentTarget);
  });

  document.getElementById('toggleForgotPassword')?.addEventListener('click', (event) => {
    event.preventDefault();
    togglePasswordVisibility('forgotPassword', event.currentTarget);
  });

  renderCategoryOptions();
  renderGroupOptions();
  updatePasswordCheck();

  if (getCurrentUser()) {
    updateGreeting();
    if (window.location.pathname.includes('inventory.html')) {
      renderInventory();
      renderCategoryList();
      renderGroupList();
    }
  }
}

init();
