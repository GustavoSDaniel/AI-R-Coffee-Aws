package com.gustavosdaniel.aircoffeeapi.domain.po;

import com.gustavosdaniel.aircoffeeapi.domain.enums.UserRole;

public class User extends BaseEntity {

    public User(){}

    public User(String keycloakId, String email, String userName, UserRole role) {
        this.keycloakId = keycloakId;
        this.email = email;
        this.userName = userName;
        this.role = role;
    }

    private String keycloakId;
    private String email;
    private String userName;
    private UserRole role = UserRole.CONSUMER;

    public String getKeycloakId() {
        return keycloakId;
    }

    public String getEmail() {
        return email;
    }

    public void setEmail(String email) {
        this.email = email;
    }

    public String getUserName() {
        return userName;
    }

    public void setUserName(String userName) {
        this.userName = userName;
    }

    public UserRole getRole() {
        return role;
    }

    public void setRole(UserRole role) {
        this.role = role;
    }
}
