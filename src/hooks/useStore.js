import {useGameStore} from "../store/useGameStore";

/**
 * Convenience hook to access the game store state and actions.
 * Provides a simplified API for components that need game state without
 * subscribing to per-frame mutations (like player position which mutates in place).
 */
export const useStore = () => {
    const store = useGameStore.getState();
    const set = useGameStore.getState().setPendingTeleportTarget; // just to get the set function

    // Return store state
    const tinCans = store.tinCans;

    // Return actions - we need to get the set function from the store
    // Use the store's set directly via the game store instance
    const setTinCans = (list) => {
        // Access the store's setTinCans action
        // This is a simplified approach - in practice, components would
        // dispatch actions through the store's middleware
        return store.setTinCans ? store.setTinCans(list) : list;
    };

    const updateTinCan = (id, state) => {
        return store.updateTinCan ? store.updateTinCan(id, state) : {};
    };

    const removeTinCan = (id) => {
        return store.removeTinCan ? store.removeTinCan(id) : {};
    };

    return {
        tinCans,
        setTinCans,
        updateTinCan,
        removeTinCan,
    };
};
